// Where the eyes have to point, relative to a head that is moving.

const RAD = Math.PI / 180;

/** The rotation the face applies to her head: Ry(yaw) . Rx(-pitch) . Rz(-roll). */
export function headMatrix({ yaw, pitch, roll }) {
  const [cy, sy] = [Math.cos(yaw * RAD), Math.sin(yaw * RAD)];
  const [cx, sx] = [Math.cos(-pitch * RAD), Math.sin(-pitch * RAD)];
  const [cz, sz] = [Math.cos(-roll * RAD), Math.sin(-roll * RAD)];
  return [
    cy * cz + sy * sx * sz, sy * sx * cz - cy * sz, sy * cx,
    cx * sz, cx * cz, -sx,
    cy * sx * sz - sy * cz, sy * sz + cy * sx * cz, cy * cx,
  ];
}

const rotate = (m, [x, y, z]) => [
  m[0] * x + m[1] * y + m[2] * z, m[3] * x + m[4] * y + m[5] * z, m[6] * x + m[7] * y + m[8] * z,
];
const unrotate = (m, [x, y, z]) => [
  m[0] * x + m[3] * y + m[6] * z, m[1] * x + m[4] * y + m[7] * z, m[2] * x + m[5] * y + m[8] * z,
];

export const direction = (yaw, pitch) => [
  Math.sin(yaw * RAD) * Math.cos(pitch * RAD), Math.sin(pitch * RAD),
  Math.cos(yaw * RAD) * Math.cos(pitch * RAD),
];
export const angles = ([x, y, z]) => ({
  yaw: Math.atan2(x, z) / RAD, pitch: Math.atan2(y, Math.hypot(x, z)) / RAD,
});

/** From the pivot her head turns about to the point between her eyes, in cm. */
const EYES_FROM_PIVOT = [0, 5.98, 9.2];

/**
 * The vestibulo-ocular reflex: eye-in-head angles that put her gaze `gaze` degrees off
 * the viewer whatever her head is doing. {0, 0} is straight into the lens. `viewer` is
 * [x, y, z] cm from where her eyes are at rest. Includes the
 * few millimetres the eyes themselves travel when the head turns about the neck.
 */
export function eyesFor(gaze, head, viewer) {
  const m = headMatrix(head);
  const eyes = rotate(m, EYES_FROM_PIVOT);
  const toViewer = angles(EYES_FROM_PIVOT.map((v, i) => v + viewer[i] - eyes[i]));
  return angles(unrotate(m, direction(gaze.yaw + toViewer.yaw, gaze.pitch + toViewer.pitch)));
}

/** The reverse, for tests: how far off the viewer her gaze lands, in degrees. */
export function gazeError(eyes, head, viewer) {
  const m = headMatrix(head);
  const at = rotate(m, EYES_FROM_PIVOT);
  const d = rotate(m, direction(eyes.yaw, eyes.pitch));
  const v = EYES_FROM_PIVOT.map((c, i) => c + viewer[i] - at[i]);
  const n = Math.hypot(...v);
  return Math.acos(Math.min(1, (d[0] * v[0] + d[1] * v[1] + d[2] * v[2]) / n)) / RAD;
}
