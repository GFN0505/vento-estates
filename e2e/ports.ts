export const sitePort = Number(process.env.E2E_SITE_PORT ?? 5390);
export const apiPort = Number(process.env.E2E_API_PORT ?? 8790);
export const siteUrl = `http://localhost:${sitePort}`;
export const apiUrl = `http://127.0.0.1:${apiPort}`;
