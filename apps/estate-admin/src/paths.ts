/** Every address inside an estate. Ids only: nothing personal may go in an address. */
export function pathsOf(estateId: string) {
  const base = `/e/${estateId}`;
  const homes = `${base}/homes`;
  const people = `${base}/people`;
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
  };
}
