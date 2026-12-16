export type ToothCluster = 'upper-left' | 'upper-right' | 'lower-left' | 'lower-right';
export type JawSide = 'upper' | 'lower';
export type LateralSide = 'left' | 'right';
export type DecoyStyle = 'normal' | 'gold' | 'decayed';

export interface ToothSpec {
  id: number;
  cluster: ToothCluster;
  jaw: JawSide;
  side: LateralSide;
  slotIndex: number; // 0 = rear molar, 3 = front fang
  /** X offset in crocodile local space (negative = left, positive = right) */
  localX: number;
  /** Z offset in crocodile local space (positive = toward snout tip / active player) */
  localZ: number;
  /** Scale multiplier for silhouette variety */
  scale: number;
  /** Label for logs */
  label: string;
}

export const TOTAL_TEETH = 16;

const CLUSTER_LABELS: Record<ToothCluster, string> = {
  'upper-left': 'Hàm Trên Trái',
  'upper-right': 'Hàm Trên Phải',
  'lower-left': 'Hàm Dưới Trái',
  'lower-right': 'Hàm Dưới Phải',
};

/**
 * 16 teeth arranged in 4 distinct clusters (4 per cluster):
 * - Upper-Left  (0..3)
 * - Upper-Right (4..7)
 * - Lower-Left  (8..11)
 * - Lower-Right (12..15)
 *
 * Notice the clear lateral & vertical separation so every cluster is easy to read
 * and click from the seated first-person camera.
 */
function buildToothSpecs(): ToothSpec[] {
  const specs: ToothSpec[] = [];
  const clusters: Array<{ cluster: ToothCluster; jaw: JawSide; side: LateralSide }> = [
    { cluster: 'upper-left', jaw: 'upper', side: 'left' },
    { cluster: 'upper-right', jaw: 'upper', side: 'right' },
    { cluster: 'lower-left', jaw: 'lower', side: 'left' },
    { cluster: 'lower-right', jaw: 'lower', side: 'right' },
  ];

  // Snout tapers slightly toward +Z (front of jaw)
  const zPositions = [0.16, 0.29, 0.42, 0.54];
  const xAbsPositions = [0.20, 0.185, 0.16, 0.115];
  const scales = [0.95, 1.05, 1.15, 1.0];

  let id = 0;
  for (const c of clusters) {
    const xSign = c.side === 'left' ? -1 : 1;
    // Slight stagger between upper and lower jaw teeth so they interlock menacingly
    const zOffset = c.jaw === 'upper' ? 0.015 : -0.01;
    const xSpread = c.jaw === 'upper' ? 1.04 : 0.94;

    for (let slot = 0; slot < 4; slot++) {
      specs.push({
        id,
        cluster: c.cluster,
        jaw: c.jaw,
        side: c.side,
        slotIndex: slot,
        localX: xSign * xAbsPositions[slot] * xSpread,
        localZ: zPositions[slot] + zOffset,
        scale: scales[slot],
        label: `${CLUSTER_LABELS[c.cluster]} #${slot + 1}`,
      });
      id++;
    }
  }
  return specs;
}

export const TOOTH_SPECS: readonly ToothSpec[] = buildToothSpecs();

export function getToothSpec(toothId: number): ToothSpec | undefined {
  return TOOTH_SPECS[toothId];
}
