export const sitePort = Number(process.env.E2E_SITE_PORT ?? 5390);
export const apiPort = Number(process.env.E2E_API_PORT ?? 8790);
export const siteUrl = `http://localhost:${sitePort}`;
export const apiUrl = `http://127.0.0.1:${apiPort}`;

// The internal admin and its own server.
export const staffSitePort = Number(process.env.E2E_STAFF_SITE_PORT ?? 5391);
export const staffApiPort = Number(process.env.E2E_STAFF_API_PORT ?? 8791);
export const staffSiteUrl = `http://localhost:${staffSitePort}`;
export const staffApiUrl = `http://127.0.0.1:${staffApiPort}`;
