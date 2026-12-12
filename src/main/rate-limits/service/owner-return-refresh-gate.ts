export function createOwnerReturnRefreshGate(minIntervalMs: number): (now: number) => boolean {
  let lastReturnAt = Number.NEGATIVE_INFINITY
  return (now) => {
    const elapsed = now - lastReturnAt
    // Admit and restamp after a backward clock change.
    if (elapsed >= 0 && elapsed < minIntervalMs) {
      return false
    }
    lastReturnAt = now
    return true
  }
}
