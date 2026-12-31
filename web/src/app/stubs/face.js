// A flat drawing in place of the real face, so the page can run before the face exists.
export async function createFace(canvas, { onProgress } = {}) {
  const g = canvas.getContext('2d')
  const stats = { fps: 0, scale: 1, triangles: 0, bytes: 0 }
  const face = {
    stats,
    resize() { const r = Math.min(2, devicePixelRatio); canvas.width = canvas.clientWidth * r; canvas.height = canvas.clientHeight * r },
    render({ curves = {}, head = {}, eyes = {} }) {
      const { width: w, height: h } = canvas, s = Math.min(h / 9, w / 5.4)
      g.setTransform(1, 0, 0, 1, 0, 0)
      const sky = g.createLinearGradient(0, 0, 0, h); sky.addColorStop(0, '#dfeaf2'); sky.addColorStop(1, '#f7f4f2')
      g.fillStyle = sky; g.fillRect(0, 0, w, h)
      g.setTransform(s, 0, 0, s, w / 2 + (head.yaw ?? 0) * s * 0.03, h * 0.4 - (head.pitch ?? 0) * s * 0.03)
      g.rotate(-(head.roll ?? 0) * Math.PI / 180)
      const oval = (x, y, a, b, c) => { g.fillStyle = c; g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fill() }
      oval(0, 5.2, 2.6, 2, '#e9edf0'); oval(0, -0.3, 1.9, 2.5, '#d9c49a'); oval(0, 2.2, 0.62, 1.5, '#e8bfae'); oval(0, 0, 1.45, 2, '#f2cdbd')
      for (const [x, lid] of [[-0.55, curves.eyeBlink_R], [0.55, curves.eyeBlink_L]]) {
        const open = 0.17 * (1 - (lid ?? 0)) + 0.01
        oval(x, -0.25, 0.27, open, '#fff')
        oval(x + (eyes.yaw ?? 0) * 0.008, -0.25 - (eyes.pitch ?? 0) * 0.005, 0.13, Math.min(0.13, open), '#5d8296')
        oval(x, -0.62 - 0.2 * (curves[x < 0 ? 'browOuterUp_R' : 'browOuterUp_L'] ?? 0), 0.3, 0.035, '#a98a5f')
      }
      oval(0, 0.98, 0.42 + 0.2 * (curves.mouthSmile_L ?? 0) - 0.18 * (curves.mouthPucker ?? 0), 0.09 + 0.5 * (curves.jawOpen ?? 0), '#c46a6a')
    },
    lipGap: (c) => c.jawOpen ?? 0,
    dispose() {},
  }
  onProgress?.(1)
  face.resize()
  return face
}
