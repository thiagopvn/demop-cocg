const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onDocumentUpdated, onDocumentWritten } = require("firebase-functions/v2/firestore");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");

const { escolherPorSenha } = require("./cadastros");

initializeApp();
const db = getFirestore();
const auth = getAuth();

// Entre cadastros com a mesma chave de login (usuário, e-mail ou RG repetido), escolhe o que tem a
// senha informada (e, entre esses, o ativo). Com um só cadastro não lê nada a mais.
async function escolherCadastro(docs, password) {
  if (docs.length === 1) return docs[0];
  const candidatos = [];
  for (const d of docs) {
    const sec = await db.collection("user_secrets").doc(d.id).get();
    candidatos.push({ id: d.id, ativo: d.data().ativo !== false, senha: sec.exists ? sec.data().password : null });
  }
  const id = escolherPorSenha(candidatos, password);
  return docs.find((d) => d.id === id) || docs[0];
}

// ============================================================
// Helper: verify caller has admin or admingeral role
// ============================================================
function requireAdmin(request) {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Usuário não autenticado.");
  }
  const role = request.auth.token.role;
  if (role !== "admin" && role !== "admingeral") {
    throw new HttpsError(
      "permission-denied",
      "Apenas administradores podem realizar esta ação."
    );
  }
}

// ============================================================
// Política de senha forte: letras E números, mínimo 8 caracteres
// ============================================================
function erroSenhaForte(senha) {
  const s = String(senha || "");
  if (!s) return "Informe a nova senha.";
  if (!/[A-Za-zÀ-ÿ]/.test(s) || !/\d/.test(s)) return "A senha deve conter números e letras.";
  if (s.length < 8) return "A senha deve ter no mínimo 8 caracteres.";
  return null;
}
const senhaForte = (senha) => erroSenhaForte(senha) === null;

// ============================================================
// a) verifyLogin — callable
//    Receives { username, password }, returns user data + custom token
// ============================================================
exports.verifyLogin = onCall({ region: "southamerica-east1" }, async (request) => {
  const { username, password } = request.data || {};

  if (!username || !password) {
    throw new HttpsError("invalid-argument", "Username e senha são obrigatórios.");
  }

  // Search by username, then email, then RG. Pode haver mais de um cadastro com o mesmo usuário ou o
  // mesmo RG: entra no que tem a senha informada (ver escolherCadastro), nunca "no primeiro que achar".
  let snap = await db.collection("users").where("username", "==", username).get();
  if (snap.empty) {
    snap = await db.collection("users").where("email", "==", username).get();
  }
  if (snap.empty) {
    snap = await db.collection("users").where("rg", "==", username).get();
  }
  if (snap.empty) {
    throw new HttpsError("not-found", "Usuário não encontrado.");
  }
  const userDoc = await escolherCadastro(snap.docs, password);

  const userData = userDoc.data();
  const userId = userDoc.id;

  // Block inactive users
  if (userData.ativo === false) {
    throw new HttpsError("permission-denied", "Conta desativada. Entre em contato com o administrador.");
  }

  // Read password from user_secrets
  const secretDoc = await db.collection("user_secrets").doc(userId).get();
  const storedPassword = secretDoc.exists ? secretDoc.data().password : null;

  if (!storedPassword || storedPassword !== password) {
    throw new HttpsError("permission-denied", "Senha incorreta.");
  }

  // Ensure Firebase Auth user exists with correct custom claims
  const role = userData.role || "user";
  let authUid = userId; // default: use Firestore doc ID as Auth UID

  try {
    // First, try to find existing Auth user by Firestore doc ID
    await auth.getUser(userId);
    authUid = userId;
  } catch (_e1) {
    // No Auth user with Firestore doc ID — try to find by email
    let existingByEmail = null;
    if (userData.email) {
      try {
        existingByEmail = await auth.getUserByEmail(userData.email);
      } catch (_e2) {
        // No Auth user with this email either
      }
    }

    if (existingByEmail) {
      // Use existing email-based Auth user
      authUid = existingByEmail.uid;
    } else {
      // Create new Auth user with Firestore doc ID as UID
      const createData = { uid: userId, displayName: userData.full_name || userData.username };
      if (userData.email && userData.email.includes("@") && userData.email.includes(".")) {
        createData.email = userData.email;
      }
      try {
        await auth.createUser(createData);
        authUid = userId;
      } catch (createErr) {
        // If email conflict or invalid email, retry without email
        if (createErr.code === "auth/email-already-exists" || createErr.code === "auth/invalid-email") {
          console.warn(`Email issue (${createErr.code}) for user ${userId}, creating Auth user without email`);
          try {
            await auth.createUser({ uid: userId, displayName: userData.full_name || userData.username });
            authUid = userId;
          } catch (retryErr) {
            if (retryErr.code === "auth/uid-already-exists") {
              console.warn(`UID conflict for user ${userId}, using existing Auth user`);
              const existingUser = await auth.getUser(userId);
              authUid = existingUser.uid;
            } else {
              console.error(`Failed to create Auth user for ${userId}:`, retryErr);
              throw new HttpsError("internal", "Erro ao configurar autenticação. Tente novamente.");
            }
          }
        } else if (createErr.code === "auth/uid-already-exists") {
          console.warn(`UID already exists for ${userId}, fetching existing user`);
          const existingUser = await auth.getUser(userId);
          authUid = existingUser.uid;
        } else {
          console.error(`Failed to create Auth user for ${userId}:`, createErr);
          throw new HttpsError("internal", "Erro ao configurar autenticação. Tente novamente.");
        }
      }
    }
  }

  // Always update custom claims on login
  try {
    await auth.setCustomUserClaims(authUid, { role, firestoreId: userId });
  } catch (claimsErr) {
    console.error(`Failed to set claims for ${authUid}:`, claimsErr);
    throw new HttpsError("internal", "Erro ao configurar permissões. Tente novamente.");
  }

  // Generate a Firebase Custom Token
  let customToken;
  try {
    customToken = await auth.createCustomToken(authUid, {
      role,
      firestoreId: userId,
    });
  } catch (tokenErr) {
    console.error(`Failed to create custom token for ${authUid}:`, tokenErr);
    throw new HttpsError("internal", "Erro ao gerar token de autenticação. Tente novamente.");
  }

  // Troca obrigatória: senha resetada/primeiro acesso OU senha fraca (política nova)
  const resetada = secretDoc.exists && secretDoc.data().must_change_password === true;
  const mustChangePassword = resetada || !senhaForte(storedPassword);

  return {
    userId,
    username: userData.username,
    email: userData.email,
    role,
    customToken,
    mustChangePassword,
    motivoTroca: resetada ? "reset" : (mustChangePassword ? "fraca" : null),
  };
});

// ============================================================
// b) checkHasUsers — callable (no auth required)
//    Returns { hasUsers: boolean }
// ============================================================
exports.checkHasUsers = onCall({ region: "southamerica-east1" }, async () => {
  const snap = await db.collection("users").limit(1).get();
  return { hasUsers: !snap.empty };
});

// ============================================================
// c) createFirstUser — callable (no auth required)
//    Creates the very first user (admin) when collection is empty
// ============================================================
exports.createFirstUser = onCall({ region: "southamerica-east1" }, async (request) => {
  const data = request.data || {};

  // Verify no users exist
  const existingSnap = await db.collection("users").limit(1).get();
  if (!existingSnap.empty) {
    throw new HttpsError(
      "already-exists",
      "Já existem usuários no sistema. Não é possível usar o primeiro acesso."
    );
  }

  const { username, full_name, email, password, rg, telefone, obm } = data;

  if (!username || !full_name || !email || !password || !rg || !telefone || !obm) {
    throw new HttpsError("invalid-argument", "Todos os campos são obrigatórios.");
  }

  // Create user doc (without password)
  const userRef = await db.collection("users").add({
    username,
    full_name,
    full_name_lower: full_name.toLowerCase(),
    email,
    role: "admin",
    rg,
    telefone,
    OBM: obm,
    created_at: new Date(),
  });

  // Store password in user_secrets (with identifying info for admingeral)
  await db.collection("user_secrets").doc(userRef.id).set({
    password,
    username,
    full_name,
    rg,
    updated_at: new Date(),
  });

  return { userId: userRef.id, message: "Primeiro usuário criado com sucesso." };
});

// ============================================================
// d) createUserAccount — callable (admin/admingeral only)
// ============================================================
exports.createUserAccount = onCall({ region: "southamerica-east1" }, async (request) => {
  requireAdmin(request);

  const data = request.data || {};
  const { username, full_name, email, role, rg, telefone, obm, posto } = data;
  // Senha inicial é sempre 123456; o militar escolhe a senha definitiva no primeiro login
  const password = "123456";

  if (!username || !full_name || !email || !role || !rg || !telefone || !obm) {
    throw new HttpsError("invalid-argument", "Todos os campos são obrigatórios.");
  }

  // Hierarchy: only admingeral can create admingeral users
  if (role === "admingeral" && request.auth.token.role !== "admingeral") {
    throw new HttpsError("permission-denied", "Apenas o administrador geral pode criar usuários admingeral.");
  }

  // Check unique username
  const usernameSnap = await db
    .collection("users")
    .where("username", "==", username)
    .limit(1)
    .get();
  if (!usernameSnap.empty) {
    throw new HttpsError("already-exists", "Username já cadastrado.");
  }

  // Check unique email
  const emailSnap = await db
    .collection("users")
    .where("email", "==", email)
    .limit(1)
    .get();
  if (!emailSnap.empty) {
    throw new HttpsError("already-exists", "Email já cadastrado.");
  }

  // RG repetido manda a cautela para a ficha errada: um RG, um cadastro
  const rgSnap = await db.collection("users").where("rg", "==", rg).limit(1).get();
  if (!rgSnap.empty) {
    const outro = rgSnap.docs[0].data();
    throw new HttpsError("already-exists", `RG ${rg} já cadastrado: ${outro.full_name || outro.username}.`);
  }

  // Create user doc (without password)
  const userRef = await db.collection("users").add({
    username,
    full_name,
    full_name_lower: full_name.toLowerCase(),
    email,
    role,
    rg,
    telefone,
    OBM: obm,
    posto: posto || "",
    created_at: new Date(),
  });

  // Store password in user_secrets (with identifying info for admingeral)
  await db.collection("user_secrets").doc(userRef.id).set({
    password,
    username,
    full_name,
    rg,
    updated_at: new Date(),
    must_change_password: true,
  });

  return { userId: userRef.id, message: "Usuário criado com sucesso." };
});

// ============================================================
// e) deleteUserAccount — callable (admin/admingeral only)
// ============================================================
exports.deleteUserAccount = onCall({ region: "southamerica-east1" }, async (request) => {
  requireAdmin(request);

  const { userId } = request.data || {};
  if (!userId) {
    throw new HttpsError("invalid-argument", "userId é obrigatório.");
  }

  const userDoc = await db.collection("users").doc(userId).get();
  if (!userDoc.exists) {
    throw new HttpsError("not-found", "Usuário não encontrado.");
  }

  // Hierarchy: only admingeral can delete admingeral users
  if (userDoc.data().role === "admingeral" && request.auth.token.role !== "admingeral") {
    throw new HttpsError("permission-denied", "Apenas o administrador geral pode excluir usuários admingeral.");
  }

  // Cadastro com cautela em aberto não é excluído: a cautela ficaria sem dono (ninguém assina nem é cobrado)
  const abertas = await db.collection("movimentacoes").where("user", "==", userId).where("status", "==", "cautelado").limit(1).get();
  if (!abertas.empty) {
    throw new HttpsError("failed-precondition", "Este cadastro tem cautela em aberto. Passe para outro cadastro ou registre a devolução antes de excluir.");
  }

  // Delete user_secrets
  try {
    await db.collection("user_secrets").doc(userId).delete();
  } catch (_e) {
    // ignore if not found
  }

  // Delete user doc
  await db.collection("users").doc(userId).delete();

  // Delete Firebase Auth user (UID = Firestore doc ID)
  try {
    await auth.deleteUser(userId);
  } catch (_e) {
    // ignore if not found in auth
  }

  return { message: "Usuário excluído com sucesso." };
});

// ============================================================
// f) resetUserPassword — callable (admin/admingeral only)
//    Resets password to "123456" and flags must_change_password
// ============================================================
exports.resetUserPassword = onCall({ region: "southamerica-east1" }, async (request) => {
  requireAdmin(request);

  const { userId } = request.data || {};
  if (!userId) {
    throw new HttpsError("invalid-argument", "userId é obrigatório.");
  }

  const userDoc = await db.collection("users").doc(userId).get();
  if (!userDoc.exists) {
    throw new HttpsError("not-found", "Usuário não encontrado.");
  }

  // Hierarchy: only admingeral can reset admingeral passwords
  if (userDoc.data().role === "admingeral" && request.auth.token.role !== "admingeral") {
    throw new HttpsError("permission-denied", "Apenas o administrador geral pode resetar senhas de admingeral.");
  }

  await db.collection("user_secrets").doc(userId).set(
    { password: "123456", must_change_password: true, updated_at: new Date() },
    { merge: true }
  );

  return { message: "Senha resetada para 123456." };
});

// ============================================================
// f2) changeOwnPassword — callable (any authenticated user)
//     Allows user to change their own password
// ============================================================
exports.changeOwnPassword = onCall({ region: "southamerica-east1" }, async (request) => {
  if (!request.auth) {
    throw new HttpsError("unauthenticated", "Usuário não autenticado.");
  }

  const firestoreId = request.auth.token.firestoreId;
  if (!firestoreId) {
    throw new HttpsError("failed-precondition", "Usuário sem ID no Firestore.");
  }

  const { currentPassword, newPassword } = request.data || {};
  if (!newPassword) {
    throw new HttpsError("invalid-argument", "Nova senha é obrigatória.");
  }

  const erro = erroSenhaForte(newPassword);
  if (erro) {
    throw new HttpsError("invalid-argument", erro);
  }

  const secretDoc = await db.collection("user_secrets").doc(firestoreId).get();
  if (!secretDoc.exists) {
    throw new HttpsError("not-found", "Dados de senha não encontrados.");
  }

  const secretData = secretDoc.data();

  // Se NÃO for troca forçada (reset ou senha fraca), confere a senha atual
  if (!secretData.must_change_password && senhaForte(secretData.password)) {
    if (!currentPassword || currentPassword !== secretData.password) {
      throw new HttpsError("permission-denied", "Senha atual incorreta.");
    }
  }

  await db.collection("user_secrets").doc(firestoreId).set(
    { password: newPassword, must_change_password: false, updated_at: new Date() },
    { merge: true }
  );

  return { message: "Senha alterada com sucesso." };
});

// ============================================================
// g) onUserRoleUpdate — Firestore trigger
//    When role field changes, update Custom Claims
// ============================================================
exports.onUserRoleUpdate = onDocumentUpdated(
  { document: "users/{userId}", region: "southamerica-east1" },
  async (event) => {
    const before = event.data.before.data();
    const after = event.data.after.data();
    const userId = event.params.userId;

    if (before.role === after.role) {
      return; // No role change
    }

    try {
      // UID = Firestore doc ID
      await auth.getUser(userId);
      await auth.setCustomUserClaims(userId, {
        role: after.role,
        firestoreId: userId,
      });
      console.log(`Custom claims updated for ${userId}: role=${after.role}`);
    } catch (e) {
      // User hasn't logged in yet (no Auth account) — claims will be set on first login
      console.log(`Auth user ${userId} not found, claims will be set on login: ${e.message}`);
    }
  }
);

// ============================================================
// h) migrateExistingUsers — callable (one-time migration)
//    Moves passwords to user_secrets, removes from users docs
// ============================================================
exports.migrateExistingUsers = onCall({ region: "southamerica-east1", timeoutSeconds: 300 }, async (request) => {
  requireAdmin(request);

  const usersSnap = await db.collection("users").get();
  const results = { migrated: 0, errors: [], total: usersSnap.size };
  console.log(`Starting migration for ${usersSnap.size} users`);

  for (const userDoc of usersSnap.docs) {
    const data = userDoc.data();
    const userId = userDoc.id;
    console.log(`Migrating user: ${userId} (${data.username || data.email})`);

    try {
      // 1. Copy password to user_secrets if exists
      if (data.password) {
        await db.collection("user_secrets").doc(userId).set(
          { password: data.password, updated_at: new Date() },
          { merge: true }
        );
      }

      // 2. Remove password from users doc
      await db.collection("users").doc(userId).update({
        password: FieldValue.delete(),
      });

      results.migrated++;
      console.log(`Successfully migrated user: ${userId}`);
    } catch (e) {
      console.error(`Error migrating user ${userId}:`, e.message);
      results.errors.push({ userId, error: e.message });
    }
  }

  console.log(`Migration complete: ${results.migrated}/${results.total} migrated, ${results.errors.length} errors`);
  return results;
});

// ============================================================
// i) enrichUserSecrets — callable (one-time)
//    Adds username, full_name, rg to existing user_secrets docs
// ============================================================
exports.enrichUserSecrets = onCall({ region: "southamerica-east1", timeoutSeconds: 300 }, async (request) => {
  requireAdmin(request);

  const secretsSnap = await db.collection("user_secrets").get();
  const results = { updated: 0, errors: [], total: secretsSnap.size };
  console.log(`Enriching ${secretsSnap.size} user_secrets docs`);

  for (const secretDoc of secretsSnap.docs) {
    const userId = secretDoc.id;
    try {
      const userDoc = await db.collection("users").doc(userId).get();
      if (!userDoc.exists) {
        results.errors.push({ userId, error: "user doc not found" });
        continue;
      }
      const userData = userDoc.data();
      await db.collection("user_secrets").doc(userId).update({
        username: userData.username || "",
        full_name: userData.full_name || "",
        rg: userData.rg || "",
      });
      results.updated++;
    } catch (e) {
      console.error(`Error enriching ${userId}:`, e.message);
      results.errors.push({ userId, error: e.message });
    }
  }

  console.log(`Enrich complete: ${results.updated}/${results.total} updated, ${results.errors.length} errors`);
  return results;
});

// ============================================================
// AGGREGATION: Helper — recalculate maintenance stats
// ============================================================
async function recalculateMaintenanceStats() {
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const endOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

  // Single fetch of all manutencoes
  const allSnap = await db.collection("manutencoes").get();
  const allDocs = allSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

  // Compute counts
  let overdue = 0;
  let scheduled = 0;
  let completed = 0;
  let pending = 0;
  let recurrent = 0;
  let todayCount = 0;

  // Chart data
  const typeCount = {};
  const priorityCount = { baixa: 0, media: 0, alta: 0, critica: 0 };

  // By month (last 6 months)
  const monthKeys = [];
  const monthCount = {};
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
    monthKeys.push(key);
    monthCount[key] = { programadas: 0, concluidas: 0 };
  }

  for (const item of allDocs) {
    const dueDate = item.dueDate?.toDate ? item.dueDate.toDate() : (item.dueDate ? new Date(item.dueDate) : null);

    // Status counts
    if (item.status === "concluida") {
      completed++;
    } else if (item.status === "pendente") {
      pending++;
      if (dueDate && dueDate < startOfDay) overdue++;
      else if (dueDate && dueDate >= startOfDay) scheduled++;
    } else if (item.status === "em_andamento") {
      pending++;
    }

    // Today count
    if (dueDate && dueDate >= startOfDay && dueDate <= endOfDay &&
        (item.status === "pendente" || item.status === "em_andamento")) {
      todayCount++;
    }

    // Recurrent
    if (item.isRecurrent === true && (item.status === "pendente" || item.status === "em_andamento")) {
      recurrent++;
    }

    // Type chart
    const type = item.type || "outros";
    typeCount[type] = (typeCount[type] || 0) + 1;

    // Priority chart
    const priority = item.priority || "media";
    if (priorityCount[priority] !== undefined) {
      priorityCount[priority]++;
    }

    // Month chart
    if (dueDate) {
      const mKey = `${dueDate.getFullYear()}-${String(dueDate.getMonth() + 1).padStart(2, "0")}`;
      if (monthCount[mKey]) {
        monthCount[mKey].programadas++;
        if (item.status === "concluida") {
          monthCount[mKey].concluidas++;
        }
      }
    }
  }

  // Materials counts (em_manutencao, inoperante)
  const [emManutSnap, inoperanteSnap] = await Promise.all([
    db.collection("materials").where("maintenance_status", "==", "em_manutencao").count().get(),
    db.collection("materials").where("maintenance_status", "==", "inoperante").count().get(),
  ]);

  const byType = Object.entries(typeCount).map(([name, value]) => ({
    name: name.charAt(0).toUpperCase() + name.slice(1),
    value,
  }));

  const byPriority = [
    { name: "Baixa", value: priorityCount.baixa, color: "#9e9e9e" },
    { name: "Média", value: priorityCount.media, color: "#2196f3" },
    { name: "Alta", value: priorityCount.alta, color: "#ff9800" },
    { name: "Crítica", value: priorityCount.critica, color: "#f44336" },
  ].filter((item) => item.value > 0);

  const byMonth = monthKeys.map((key) => {
    const d = new Date(key + "-01");
    const name = d.toLocaleDateString("pt-BR", { month: "short", year: "2-digit" });
    return { name, ...monthCount[key] };
  });

  const statsDoc = {
    stats: {
      inMaintenance: emManutSnap.data().count,
      overdue,
      inoperant: inoperanteSnap.data().count,
      scheduled,
      completed,
      pending,
      recurrent,
      todayCount,
    },
    chartData: { byType, byPriority, byMonth },
    updatedAt: FieldValue.serverTimestamp(),
  };

  await db.collection("aggregations").doc("maintenance_stats").set(statsDoc);
  console.log("Maintenance stats aggregation updated:", JSON.stringify(statsDoc.stats));
  return statsDoc;
}

// ============================================================
// j) onMaintenanceChange — Firestore trigger
//    Recalculates aggregation when any manutencao is created/updated/deleted
// ============================================================
exports.onMaintenanceChange = onDocumentWritten(
  { document: "manutencoes/{docId}", region: "southamerica-east1" },
  async () => {
    try {
      await recalculateMaintenanceStats();
    } catch (e) {
      console.error("Error recalculating maintenance stats:", e);
    }
  }
);

// ============================================================
// k) onMaterialStatusChange — Firestore trigger
//    Recalculates aggregation when material maintenance_status changes
// ============================================================
exports.onMaterialStatusChange = onDocumentUpdated(
  { document: "materials/{docId}", region: "southamerica-east1" },
  async (event) => {
    const before = event.data.before.data();
    const after = event.data.after.data();

    // Only recalculate if maintenance_status changed
    if (before.maintenance_status === after.maintenance_status) return;

    try {
      await recalculateMaintenanceStats();
    } catch (e) {
      console.error("Error recalculating maintenance stats on material change:", e);
    }
  }
);

// ============================================================
// l) scheduledMaintenanceStatsUpdate — Cron (daily at 6:00 AM BRT)
//    Recalculates stats daily to keep "overdue" and "today" counts accurate
// ============================================================
exports.scheduledMaintenanceStatsUpdate = onSchedule(
  {
    schedule: "0 6 * * *",
    timeZone: "America/Sao_Paulo",
    region: "southamerica-east1",
  },
  async () => {
    try {
      await recalculateMaintenanceStats();
      console.log("Scheduled maintenance stats update completed.");
    } catch (e) {
      console.error("Error in scheduled maintenance stats update:", e);
    }
  }
);

// ============================================================
// CALENDAR HELPERS
// ============================================================
function calcNextDate(fromDate, recurrenceType, customDays) {
  if (!fromDate || !recurrenceType) return null;
  const d = new Date(fromDate);
  const fixedDays = { cada_90_dias: 90, cada_120_dias: 120, cada_180_dias: 180, cada_365_dias: 365 };
  if (fixedDays[recurrenceType]) {
    d.setDate(d.getDate() + fixedDays[recurrenceType]);
    return d;
  }
  switch (recurrenceType) {
    case "diaria": d.setDate(d.getDate() + 1); break;
    case "semanal": d.setDate(d.getDate() + 7); break;
    case "quinzenal": d.setDate(d.getDate() + 15); break;
    case "mensal": d.setMonth(d.getMonth() + 1); break;
    case "bimestral": d.setMonth(d.getMonth() + 2); break;
    case "trimestral": d.setMonth(d.getMonth() + 3); break;
    case "semestral": d.setMonth(d.getMonth() + 6); break;
    case "anual": d.setFullYear(d.getFullYear() + 1); break;
    case "customizado":
      if (customDays) d.setDate(d.getDate() + customDays);
      else return null;
      break;
    default: return null;
  }
  return d;
}

function getDayInterval(recurrenceType, customDays) {
  const fixedDays = { cada_90_dias: 90, cada_120_dias: 120, cada_180_dias: 180, cada_365_dias: 365 };
  if (fixedDays[recurrenceType]) return fixedDays[recurrenceType];
  switch (recurrenceType) {
    case "diaria": return 1;
    case "semanal": return 7;
    case "quinzenal": return 15;
    case "customizado": return customDays || null;
    default: return null;
  }
}

function getMonthInterval(recurrenceType) {
  switch (recurrenceType) {
    case "mensal": return 1;
    case "bimestral": return 2;
    case "trimestral": return 3;
    case "semestral": return 6;
    case "anual": return 12;
    default: return null;
  }
}

// ============================================================
// m) getCalendarMaintenances — callable
//    Projects maintenance occurrences for a given month
// ============================================================
exports.getCalendarMaintenances = onCall({ region: "southamerica-east1" }, async (request) => {
  const { year, month } = request.data || {};

  if (!year || !month || month < 1 || month > 12) {
    throw new HttpsError("invalid-argument", "year e month são obrigatórios (month: 1-12).");
  }

  const startOfMonth = new Date(year, month - 1, 1);
  const endOfMonth = new Date(year, month, 0, 23, 59, 59, 999);

  const snap = await db.collection("manutencoes")
    .where("status", "in", ["pendente", "em_andamento"])
    .get();

  const calendarDays = {};

  for (const docSnap of snap.docs) {
    const data = docSnap.data();
    const id = docSnap.id;
    const rawDue = data.dueDate;
    const dueDate = rawDue && rawDue.toDate ? rawDue.toDate() : (rawDue ? new Date(rawDue) : null);
    if (!dueDate || isNaN(dueDate.getTime())) continue;

    const baseInfo = {
      id,
      materialId: data.materialId || "",
      materialDescription: data.materialDescription || "",
      materialCategory: data.materialCategory || "",
      type: data.type || "",
      description: data.description || "",
      priority: data.priority || "media",
      status: data.status || "pendente",
      isRecurrent: data.isRecurrent || false,
      recurrenceType: data.recurrenceType || null,
      customRecurrenceDays: data.customRecurrenceDays || null,
      estimatedDuration: data.estimatedDuration || null,
    };

    // Add actual maintenance if dueDate falls in this month
    if (dueDate >= startOfMonth && dueDate <= endOfMonth) {
      const day = String(dueDate.getDate());
      if (!calendarDays[day]) calendarDays[day] = [];
      calendarDays[day].push({
        ...baseInfo,
        dueDate: dueDate.toISOString(),
        isProjected: false,
      });
    }

    // Project future occurrences for recurrent maintenances
    if (data.isRecurrent && data.recurrenceType) {
      const rawEnd = data.recurrenceEndDate;
      const recurrenceEndDate = rawEnd && rawEnd.toDate ? rawEnd.toDate() : null;
      const maxDate = recurrenceEndDate && recurrenceEndDate < endOfMonth
        ? recurrenceEndDate : endOfMonth;

      let current = new Date(dueDate);

      // Fast-forward for day-based recurrence
      const dayInterval = getDayInterval(data.recurrenceType, data.customRecurrenceDays);
      if (dayInterval && current < startOfMonth) {
        const diffDays = Math.floor((startOfMonth.getTime() - current.getTime()) / 86400000);
        const jumps = Math.max(0, Math.floor(diffDays / dayInterval) - 1);
        if (jumps > 0) {
          current = new Date(current.getTime() + jumps * dayInterval * 86400000);
        }
      }

      // Fast-forward for month-based recurrence
      const monthInterval = getMonthInterval(data.recurrenceType);
      if (monthInterval && current < startOfMonth) {
        const monthsDiff =
          (startOfMonth.getFullYear() - current.getFullYear()) * 12 +
          (startOfMonth.getMonth() - current.getMonth());
        const jumps = Math.max(0, Math.floor(monthsDiff / monthInterval) - 1);
        if (jumps > 0) {
          const newCurrent = new Date(current);
          newCurrent.setMonth(newCurrent.getMonth() + jumps * monthInterval);
          current = newCurrent;
        }
      }

      let safetyCounter = 0;
      while (current <= maxDate && safetyCounter < 2000) {
        const next = calcNextDate(current, data.recurrenceType, data.customRecurrenceDays);
        if (!next || next.getTime() <= current.getTime()) break;
        current = next;
        safetyCounter++;
        if (current > maxDate) break;
        if (current >= startOfMonth && current.getTime() !== dueDate.getTime()) {
          const day = String(current.getDate());
          if (!calendarDays[day]) calendarDays[day] = [];
          calendarDays[day].push({
            ...baseInfo,
            dueDate: current.toISOString(),
            isProjected: true,
            sourceDueDate: dueDate.toISOString(),
          });
        }
      }
    }
  }

  return { calendarDays, year, month };
});

// ============================================================
// Chat interno, avisos, transferencia de cautela, presenca e push
// ============================================================
// ============================================================
// Busca por foto: identifica o material fotografado com o Claude
// (claude-opus-5) e devolve nome + termos de busca. A pesquisa
// entre os materiais do DEMOP é feita no app (sem custo).
// Segredo: `firebase functions:secrets:set ANTHROPIC_API_KEY`
// ============================================================
const { defineSecret } = require("firebase-functions/params");
const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");

const VISAO_MODELO = "claude-opus-5";
const VISAO_ROLES = new Set(["admin", "admingeral", "BensPatrimoniais"]);
const VISAO_MEDIA_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const VISAO_MAX_BYTES = 4 * 1024 * 1024;

const VISAO_SISTEMA = [
  "Você identifica materiais e equipamentos operacionais fotografados no depósito (DEMOP) de um quartel do Corpo de Bombeiros Militar do Estado do Rio de Janeiro (CBMERJ).",
  "Responda em português do Brasil, com os nomes usados por bombeiros em estoque: bomba costal, abafador, halligan, tesourão, alavanca, esguicho, mangueira, extintor PQS, capacete Gallet F1, cilindro de ar, EPR, corda de salvamento, luva de raspa, jardineira, etc.",
  "Concentre-se no objeto principal da foto. Se houver dúvida entre objetos parecidos, liste os candidatos nos termos de busca, do mais provável para o menos provável.",
  "Os termos devem ser curtos (1 a 4 palavras), no singular, sem marca quando ela não estiver visível.",
].join(" ");

const VISAO_ESQUEMA = {
  type: "object",
  properties: {
    objeto: { type: "string", description: "Nome curto do objeto principal, como usado no estoque de bombeiros" },
    termos: {
      type: "array",
      items: { type: "string" },
      description: "De 3 a 6 termos de busca (sinônimos, variações e nomes de modelo), do mais provável para o menos provável",
    },
    categoria: { type: "string", description: "Categoria genérica: combate a incêndio, salvamento, EPI, ferramenta, comunicação, mergulho, outro" },
    descricao: { type: "string", description: "Uma frase sobre o que se vê: cor, marca, estado, quantidade" },
    confianca: { type: "string", enum: ["alta", "media", "baixa"] },
  },
  required: ["objeto", "termos", "categoria", "descricao", "confianca"],
  additionalProperties: false,
};

function extrairJson(texto) {
  try { return JSON.parse(texto); } catch (_) { /* tenta recortar */ }
  const ini = texto.indexOf("{");
  const fim = texto.lastIndexOf("}");
  if (ini >= 0 && fim > ini) {
    try { return JSON.parse(texto.slice(ini, fim + 1)); } catch (_) { /* cai no erro abaixo */ }
  }
  throw new HttpsError("internal", "A resposta do reconhecimento veio em formato inesperado.");
}

exports.identificarMaterialPorFoto = onCall(
  { region: "southamerica-east1", secrets: [ANTHROPIC_API_KEY], memory: "512MiB", timeoutSeconds: 60 },
  async (request) => {
    if (!request.auth) throw new HttpsError("unauthenticated", "Usuário não autenticado.");
    if (!VISAO_ROLES.has(request.auth.token.role)) {
      throw new HttpsError("permission-denied", "Seu perfil não pode usar a busca por foto.");
    }
    const { imagemBase64, mediaType } = request.data || {};
    if (typeof imagemBase64 !== "string" || imagemBase64.length < 100) {
      throw new HttpsError("invalid-argument", "Envie a foto em base64.");
    }
    if (!VISAO_MEDIA_TYPES.has(mediaType)) {
      throw new HttpsError("invalid-argument", "Formato de imagem não suportado (use JPEG, PNG ou WebP).");
    }
    if (imagemBase64.length * 0.75 > VISAO_MAX_BYTES) {
      throw new HttpsError("invalid-argument", "Foto muito grande. Tente novamente (o app comprime antes de enviar).");
    }

    const Anthropic = require("@anthropic-ai/sdk");
    const client = new Anthropic({ apiKey: ANTHROPIC_API_KEY.value() });

    let response;
    try {
      response = await client.beta.messages.create({
        model: VISAO_MODELO,
        max_tokens: 1024,
        // Fallback automático caso o classificador de segurança recuse a imagem.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        output_config: { effort: "low", format: { type: "json_schema", schema: VISAO_ESQUEMA } },
        system: VISAO_SISTEMA,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType, data: imagemBase64 } },
              { type: "text", text: "Identifique o material desta foto e devolva o JSON pedido." },
            ],
          },
        ],
      });
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) throw new HttpsError("failed-precondition", "Chave da API de reconhecimento inválida. Avise o administrador.");
      if (e instanceof Anthropic.RateLimitError) throw new HttpsError("resource-exhausted", "Muitas fotos em pouco tempo. Aguarde alguns segundos e tente de novo.");
      if (e instanceof Anthropic.BadRequestError) throw new HttpsError("invalid-argument", `Imagem recusada pelo reconhecimento: ${e.message}`);
      console.error("identificarMaterialPorFoto:", e);
      throw new HttpsError("unavailable", "O serviço de reconhecimento não respondeu. Tente novamente.");
    }

    if (response.stop_reason === "refusal") {
      throw new HttpsError("failed-precondition", "O reconhecimento não pôde analisar esta foto. Tente outro ângulo.");
    }
    const texto = (response.content || []).filter((b) => b.type === "text").map((b) => b.text).join("");
    const dados = extrairJson(texto);
    const termos = Array.isArray(dados.termos) ? dados.termos.map((t) => String(t).trim()).filter(Boolean).slice(0, 6) : [];
    const objeto = String(dados.objeto || termos[0] || "").trim();
    if (!objeto) throw new HttpsError("internal", "Não foi possível identificar o material na foto.");

    const usage = response.usage || {};
    return {
      objeto,
      termos: termos.length ? termos : [objeto],
      categoria: String(dados.categoria || ""),
      descricao: String(dados.descricao || ""),
      confianca: ["alta", "media", "baixa"].includes(dados.confianca) ? dados.confianca : "media",
      modelo: response.model || VISAO_MODELO,
      tokens: { entrada: usage.input_tokens || 0, saida: usage.output_tokens || 0 },
    };
  }
);

Object.assign(exports, require("./chat"));
