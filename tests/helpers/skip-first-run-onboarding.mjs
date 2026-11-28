export async function skipFirstRunOnboarding(baseUrl, credentials) {
  let authResponse = await fetch(new URL("/api/auth/login", baseUrl), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(credentials),
  });

  if (authResponse.status === 401) {
    const registration = await fetch(new URL("/api/auth/register", baseUrl), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...credentials,
        confirmPassword: credentials.password,
        firstName: "Browser",
        lastName: "Test",
      }),
    });
    if (registration.status === 201) {
      authResponse = registration;
    } else {
      authResponse = await fetch(new URL("/api/auth/login", baseUrl), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(credentials),
      });
    }
  }

  if (authResponse.status !== 200 && authResponse.status !== 201) {
    throw new Error("Could not authenticate the isolated browser test account.");
  }

  const cookie = authResponse.headers.get("set-cookie")?.split(";", 1)[0];
  if (!cookie) throw new Error("The isolated browser test account has no session cookie.");

  const headers = { Cookie: cookie };
  const stateResponse = await fetch(new URL("/api/onboarding", baseUrl), { headers });
  if (!stateResponse.ok) {
    throw new Error("Could not read onboarding state for the isolated browser test account.");
  }
  const state = await stateResponse.json();
  if (!state.shouldAutoStart) return;

  const firstStep = state.scenario.steps[0];
  if (!firstStep) throw new Error("The isolated browser test account has no onboarding steps.");

  const progressResponse = await fetch(new URL("/api/onboarding/progress", baseUrl), {
    method: "PUT",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      tourKey: state.scenario.tourKey,
      version: state.scenario.version,
      accessSignature: state.accessSignature,
      status: "skipped",
      currentStepId: firstStep.id,
    }),
  });
  if (!progressResponse.ok) {
    throw new Error("Could not dismiss onboarding for the isolated browser test account.");
  }
}
