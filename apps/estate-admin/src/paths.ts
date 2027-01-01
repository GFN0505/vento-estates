/** Every address inside an estate. Ids only: nothing personal may go in an address. */
export function pathsOf(estateId: string) {
  const base = `/e/${estateId}`;
  const homes = `${base}/homes`;
  const people = `${base}/people`;
  const company = `${base}/company`;
  return {
    overview: base,
    homes,
    addHomes: `${homes}/add`,
    home: (homeId: string) => `${homes}/${homeId}`,
    addPerson: (homeId: string) => `${homes}/${homeId}/add-person`,
    moveOut: (homeId: string, occupancyId: string) => `${homes}/${homeId}/move-out/${occupancyId}`,
    people,
    addRole: `${people}/add-role`,
    history: `${base}/history`,
    company,
    changeCompany: `${company}/change`,
    homesToCheck: `${base}/homes-to-check`,
    reviewAccess: `${base}/review-access`,
  };
}

/** Every address for the admins of a management company. */
export function companyPathsOf(companyId: string) {
  const base = `/c/${companyId}`;
  const people = `${base}/people`;
  return {
    estates: base,
    people,
    addPerson: `${people}/add`,
    person: (memberId: string) => `${people}/${memberId}`,
  };
}
