import { localAccount, localOrigin } from './local-fixture.mjs';

function post(path, options) {
  return fetch(new URL(path, localOrigin), {
    method: 'POST',
    redirect: 'manual',
    ...options,
    headers: { origin: localOrigin, ...options.headers },
    signal: AbortSignal.timeout(15_000)
  });
}

function authenticate(action) {
  return post(`/api/auth/${action}/email`, {
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(localAccount)
  });
}

try {
  let response = await authenticate('sign-in');
  if (response.status === 401) {
    await response.body?.cancel();
    response = await authenticate('sign-up');
    if (response.status === 422) {
      await response.body?.cancel();
      response = await authenticate('sign-in');
    }
  }

  await response.body?.cancel();
  if (!response.ok) {
    throw new Error(`Local account setup failed (HTTP ${response.status}).`);
  }

  const cookie = response.headers
    .getSetCookie()
    .map((value) => value.split(';', 1)[0])
    .join('; ');
  if (!cookie) throw new Error('Local account setup did not establish a session.');

  const logout = await post('/logout', {
    headers: { cookie },
    body: new URLSearchParams({ redirectTo: '/login' })
  });
  await logout.body?.cancel();
  if (logout.status !== 303 || logout.headers.get('location') !== '/login') {
    throw new Error(`Local seed sign-out failed (HTTP ${logout.status}).`);
  }

  console.log('Synthetic local account is ready.');
} catch (error) {
  console.error(error instanceof Error ? error.message : 'Local account setup failed.');
  process.exitCode = 1;
}
