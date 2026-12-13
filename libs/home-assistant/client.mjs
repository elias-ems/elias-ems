/**
 * @param {string} token
 * @param {number} timeoutMs
 */
export function homeAssistantRequest(token, timeoutMs) {
  return {
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
  };
}

/** @template T @param {T[][] | null} body @returns {T[]} */
export function historyRows(body) {
  return Array.isArray(body?.[0]) ? body[0] : [];
}
