// Fit whole cards, including gaps, in layout pixels. OBS can scale the scene independently.
export function fitCards(n: number, width: number, height: number, gap: number, ratio = 4 / 3) {
  let size = 0
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols)
    size = Math.max(
      size,
      Math.min((width - (cols - 1) * gap) / cols, ((height - (rows - 1) * gap) * ratio) / rows),
    )
  }
  // Keep sub-pixel layout rounding from wrapping the last card onto an extra line.
  const w = Math.max(1, Math.floor(size * 64) / 64)
  return { width: w, height: Math.floor((w / ratio) * 64) / 64 }
}
