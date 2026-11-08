/** Staff may run the existing dish translation on a demo venue they are building. */
export function staffMayTranslateDemoDish({ callerRole, ownerIsDemoVenue }) {
  const staff = callerRole === 'admin' || callerRole === 'staff';
  return staff && ownerIsDemoVenue === true;
}
