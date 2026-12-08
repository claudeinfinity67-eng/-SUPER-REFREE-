async function postAccountRequest(apiUrl, payload, fetchImpl) {
  if (!apiUrl) {
    throw new Error("Le service de compte n’est pas configuré. Contactez l’administrateur.");
  }

  let response;
  try {
    response = await fetchImpl(apiUrl, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("Impossible de joindre le service de compte. Vérifiez la connexion Internet.");
  }

  let result;
  try {
    result = await response.json();
  } catch {
    throw new Error("Le service de compte a renvoyé une réponse illisible.");
  }

  if (!response.ok || !result?.ok) {
    throw new Error(result?.error || `Le service de compte a répondu avec le code ${response.status}.`);
  }
  return result;
}

function cleanEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function validatePassword(password) {
  if (typeof password !== "string" || password.length < 10) {
    throw new Error("Choisissez un mot de passe d’au moins 10 caractères.");
  }
  if (password.length > 128) {
    throw new Error("Le mot de passe ne peut pas dépasser 128 caractères.");
  }
}

export async function requestAccountCode(apiUrl, { name, email }, fetchImpl = fetch) {
  const cleanName = typeof name === "string" ? name.trim() : "";
  const cleanEmailAddress = cleanEmail(email);
  if (cleanName.length < 2) throw new Error("Saisissez votre nom.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmailAddress)) {
    throw new Error("Saisissez une adresse e-mail valide.");
  }
  return postAccountRequest(apiUrl, {
    action: "request-code",
    name: cleanName,
    email: cleanEmailAddress,
  }, fetchImpl);
}

export async function verifyRegistrationCode(apiUrl, { email, code }, fetchImpl = fetch) {
  const cleanEmailAddress = cleanEmail(email);
  const cleanCode = typeof code === "string" ? code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(cleanCode)) {
    throw new Error("Saisissez le code à 6 chiffres reçu par e-mail.");
  }
  return postAccountRequest(apiUrl, {
    action: "verify-registration-code",
    email: cleanEmailAddress,
    code: cleanCode,
  }, fetchImpl);
}

export async function createAccount(apiUrl, {
  verificationToken,
  username,
  password,
  passwordConfirmation,
}, fetchImpl = fetch) {
  const cleanUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (!/^[a-z0-9._-]{3,24}$/.test(cleanUsername)) {
    throw new Error("Le nom d’utilisateur doit contenir 3 à 24 lettres, chiffres, points, tirets ou soulignements.");
  }
  validatePassword(password);
  if (password !== passwordConfirmation) {
    throw new Error("Les deux mots de passe ne sont pas identiques.");
  }
  if (typeof verificationToken !== "string" || verificationToken.length < 20) {
    throw new Error("Vérifiez votre adresse e-mail avant de créer le compte.");
  }

  return postAccountRequest(apiUrl, {
    action: "create-account",
    verificationToken,
    username: cleanUsername,
    password,
  }, fetchImpl);
}

export async function loginAccount(apiUrl, { username, password }, fetchImpl = fetch) {
  const cleanUsername = typeof username === "string" ? username.trim().toLowerCase() : "";
  if (!/^[a-z0-9._-]{3,24}$/.test(cleanUsername)) {
    throw new Error("Saisissez un nom d’utilisateur valide.");
  }
  if (typeof password !== "string" || !password) {
    throw new Error("Saisissez votre mot de passe.");
  }
  return postAccountRequest(apiUrl, {
    action: "login",
    username: cleanUsername,
    password,
  }, fetchImpl);
}
