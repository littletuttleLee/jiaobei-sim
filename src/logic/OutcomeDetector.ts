export type BlockFace = 'yang' | 'yin' | 'standing';
export type ThrowOutcomeType = 'sheng' | 'xiao' | 'yin' | 'li';

export interface QuaternionLike {
  x: number;
  y: number;
  z: number;
  w: number;
}

export interface ThrowResult {
  type: ThrowOutcomeType;
  title: string;
  subtitle: string;
  description: string;
  faces: [BlockFace, BlockFace];
}

const FACE_THRESHOLD = 0.65;

/**
 * Determines which face of a Jiaobei block is pointing upward.
 *
 * Coordinate convention:
 * - Local flat face (陽面 / 平面) outward normal is (0, -1, 0).
 * - Rotating (0, -1, 0) by unit quaternion q = (x, y, z, w) yields:
 *     worldY = -(1 - 2 * (x^2 + z^2)) = 2 * (x^2 + z^2) - 1
 * - worldY > 0.65  => 'yang' (平面朝上 / 陽面)
 * - worldY < -0.65 => 'yin'  (凸面朝上 / 陰面)
 * - otherwise      => 'standing' (立筊 / 側立)
 */
export function detectBlockFace(q: QuaternionLike): BlockFace {
  const lenSq = q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w;
  if (lenSq <= 1e-12) {
    return 'yin';
  }

  const worldY = (2 * (q.x * q.x + q.z * q.z)) / lenSq - 1;

  if (worldY > FACE_THRESHOLD) {
    return 'yang';
  }
  if (worldY < -FACE_THRESHOLD) {
    return 'yin';
  }
  return 'standing';
}

const OUTCOME_METADATA: Record<
  ThrowOutcomeType,
  { title: string; subtitle: string; description: string }
> = {
  sheng: {
    title: '聖筊',
    subtitle: '一平一凸・神明應允',
    description:
      '陰陽調和，代表神明首肯、所求可行或事情順遂；若為重要決斷，傳統常連續擲出三聖筊以示圓滿確認。',
  },
  xiao: {
    title: '笑筊',
    subtitle: '兩面皆平・微笑未決',
    description:
      '雙陽朝上，表示神明微笑不語，可能所問尚不明確、機緣未熟，或心中已有定見，建議釐清問題後誠心再擲。',
  },
  yin: {
    title: '陰筊',
    subtitle: '兩面皆凸・不宜或暫緩',
    description:
      '雙陰朝上（亦稱怒筊、蓋筊），表示神明不同意、時機未到或此事不宜強求，建議暫緩行事並審慎思量。',
  },
  li: {
    title: '立筊',
    subtitle: '神明顯靈・罕見吉兆',
    description:
      '筊杯側立不倒，乃極為罕見之殊勝徵兆，象徵神明特別垂示或有重大指引，宜虔誠稟問詳情。',
  },
};

export function evaluateThrow(
  q1: QuaternionLike,
  q2: QuaternionLike,
): ThrowResult {
  const f1 = detectBlockFace(q1);
  const f2 = detectBlockFace(q2);

  let type: ThrowOutcomeType;
  if (f1 === 'standing' || f2 === 'standing') {
    type = 'li';
  } else if (f1 !== f2) {
    type = 'sheng';
  } else if (f1 === 'yang') {
    type = 'xiao';
  } else {
    type = 'yin';
  }

  const meta = OUTCOME_METADATA[type];
  return {
    type,
    title: meta.title,
    subtitle: meta.subtitle,
    description: meta.description,
    faces: [f1, f2],
  };
}
