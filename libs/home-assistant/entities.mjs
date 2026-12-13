/** @param {unknown} id @returns {id is string} */
export function isSensorId(id) {
  return (
    typeof id === "string" &&
    id.length <= 255 &&
    /^sensor\.[a-z0-9_]+$/.test(id)
  );
}
