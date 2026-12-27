import { describe, expect, it } from 'vitest';
import {
  detectBlockFace,
  evaluateThrow,
  type QuaternionLike,
} from './OutcomeDetector';

function quatFromAxisAngle(
  ax: number,
  ay: number,
  az: number,
  angleRad: number,
): QuaternionLike {
  const len = Math.hypot(ax, ay, az) || 1;
  const half = angleRad * 0.5;
  const s = Math.sin(half) / len;
  return {
    x: ax * s,
    y: ay * s,
    z: az * s,
    w: Math.cos(half),
  };
}

const IDENTITY: QuaternionLike = { x: 0, y: 0, z: 0, w: 1 };
const FLIP_X_180: QuaternionLike = quatFromAxisAngle(1, 0, 0, Math.PI);
const FLIP_Z_180: QuaternionLike = quatFromAxisAngle(0, 0, 1, Math.PI);
const STAND_X_90: QuaternionLike = quatFromAxisAngle(1, 0, 0, Math.PI / 2);
const STAND_Z_90: QuaternionLike = quatFromAxisAngle(0, 0, 1, Math.PI / 2);

describe('detectBlockFace', () => {
  it('detects yin when flat face points down (identity)', () => {
    expect(detectBlockFace(IDENTITY)).toBe('yin');
  });

  it('detects yang when flipped 180 degrees around X or Z', () => {
    expect(detectBlockFace(FLIP_X_180)).toBe('yang');
    expect(detectBlockFace(FLIP_Z_180)).toBe('yang');
  });

  it('detects standing (立筊) when rotated 90 degrees onto its side', () => {
    expect(detectBlockFace(STAND_X_90)).toBe('standing');
    expect(detectBlockFace(STAND_Z_90)).toBe('standing');
  });

  it('is invariant to yaw rotation around the Y axis', () => {
    const yawYin = quatFromAxisAngle(0, 1, 0, 1.23);
    expect(detectBlockFace(yawYin)).toBe('yin');

    // 180 deg around X combined with yaw around Y => still yang
    const qYangYaw: QuaternionLike = {
      x: Math.cos(0.7),
      y: 0,
      z: Math.sin(0.7),
      w: 0,
    };
    expect(detectBlockFace(qYangYaw)).toBe('yang');
  });

  it('handles tilted angles on both sides of the 0.65 threshold', () => {
    // cos(35 deg) ≈ 0.819 > 0.65 => still yin
    expect(detectBlockFace(quatFromAxisAngle(1, 0, 0, (35 * Math.PI) / 180))).toBe('yin');
    // cos(145 deg) ≈ -0.819 => worldY ≈ +0.819 > 0.65 => still yang
    expect(detectBlockFace(quatFromAxisAngle(1, 0, 0, (145 * Math.PI) / 180))).toBe('yang');
    // cos(60 deg) = 0.5 < 0.65 => standing
    expect(detectBlockFace(quatFromAxisAngle(1, 0, 0, (60 * Math.PI) / 180))).toBe('standing');
    // cos(120 deg) = -0.5 => worldY = 0.5 < 0.65 => standing
    expect(detectBlockFace(quatFromAxisAngle(0, 0, 1, (120 * Math.PI) / 180))).toBe('standing');
  });

  it('normalizes non-unit quaternions safely', () => {
    expect(detectBlockFace({ x: 3.5, y: 0, z: 0, w: 0 })).toBe('yang');
    expect(detectBlockFace({ x: 0, y: 0, z: 0, w: 4.2 })).toBe('yin');
    expect(detectBlockFace({ x: 0, y: 0, z: 0, w: 0 })).toBe('yin');
  });
});

describe('evaluateThrow', () => {
  it('returns 聖筊 (sheng) for one yang and one yin in either order', () => {
    const r1 = evaluateThrow(FLIP_X_180, IDENTITY);
    expect(r1.type).toBe('sheng');
    expect(r1.title).toBe('聖筊');
    expect(r1.faces).toEqual(['yang', 'yin']);
    expect(r1.subtitle.length).toBeGreaterThan(0);
    expect(r1.description.length).toBeGreaterThan(0);

    const r2 = evaluateThrow(IDENTITY, FLIP_Z_180);
    expect(r2.type).toBe('sheng');
    expect(r2.title).toBe('聖筊');
    expect(r2.faces).toEqual(['yin', 'yang']);
  });

  it('returns 笑筊 (xiao) when both blocks land yang', () => {
    const res = evaluateThrow(FLIP_X_180, FLIP_Z_180);
    expect(res.type).toBe('xiao');
    expect(res.title).toBe('笑筊');
    expect(res.faces).toEqual(['yang', 'yang']);
    expect(res.subtitle.length).toBeGreaterThan(0);
    expect(res.description.length).toBeGreaterThan(0);
  });

  it('returns 陰筊 (yin) when both blocks land yin', () => {
    const res = evaluateThrow(IDENTITY, quatFromAxisAngle(0, 1, 0, 0.8));
    expect(res.type).toBe('yin');
    expect(res.title).toBe('陰筊');
    expect(res.faces).toEqual(['yin', 'yin']);
    expect(res.subtitle.length).toBeGreaterThan(0);
    expect(res.description.length).toBeGreaterThan(0);
  });

  it('returns 立筊 (li) whenever either or both blocks are standing', () => {
    const r1 = evaluateThrow(STAND_X_90, IDENTITY);
    expect(r1.type).toBe('li');
    expect(r1.title).toBe('立筊');
    expect(r1.faces).toEqual(['standing', 'yin']);

    const r2 = evaluateThrow(FLIP_X_180, STAND_Z_90);
    expect(r2.type).toBe('li');
    expect(r2.title).toBe('立筊');
    expect(r2.faces).toEqual(['yang', 'standing']);

    const r3 = evaluateThrow(STAND_X_90, STAND_Z_90);
    expect(r3.type).toBe('li');
    expect(r3.title).toBe('立筊');
    expect(r3.faces).toEqual(['standing', 'standing']);
  });
});
