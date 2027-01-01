/** Every address on this site. Ids only: nothing personal may go in an address. */
export const paths = {
  signIn: "/sign-in",
  setUpPasskey: "/set-up-passkey",
  estates: "/estates",
  addEstate: "/estates/add",
  estate: (id: string) => `/estates/${id}`,
  companies: "/companies",
  addCompany: "/companies/add",
  blockedNumbers: "/blocked-numbers",
  settings: "/settings",
  staff: "/staff",
  activity: "/activity",
};
