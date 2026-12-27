import { describe, expect, it } from 'vitest';
import { createJiaobeiHullSegments } from '../geometry/JiaobeiGeometry';
import {
  evaluateThrow,
  type BlockFace,
  type ThrowOutcomeType,
} from '../logic/OutcomeDetector';
import { PhysicsWorld } from './PhysicsWorld';

describe('PhysicsWorld headless Rapier3D simulation', () => {
  it('positions blocks in cupped ready pose and resets settled state', async () => {
    const hulls = createJiaobeiHullSegments();
    const physics = await PhysicsWorld.create(hulls);

    try {
      physics.setReadyPose(0.5, 0.4);
      expect(physics.isSettled()).toBe(false);

      const [t0, t1] = physics.getTransforms();
      expect(t0.position.x).toBeLessThan(0);
      expect(t1.position.x).toBeGreaterThan(0);
      expect(t0.position.y).toBeGreaterThan(1.4);
      expect(t0.position.y).toBeLessThan(1.85);
      expect(t0.position.z).toBeGreaterThan(1.0);
      expect(t1.position.z).toBeGreaterThan(1.0);
    } finally {
      physics.dispose();
    }
  });

  it(
    'settles cleanly within arena bounds, emits impacts, and produces non-degenerate outcomes across 36 throws',
    async () => {
      const hulls = createJiaobeiHullSegments();
      const physics = await PhysicsWorld.create(hulls);

      const NUM_THROWS = 36;
      const STEP_DT = 1 / 60;
      const MAX_STEPS = 420; // 7.0s simulated time (above 6.0s cap)

      let floorImpacts = 0;
      let pairImpacts = 0;

      physics.setOnImpact((impact) => {
        expect(impact.intensity).toBeGreaterThan(0);
        expect(impact.intensity).toBeLessThanOrEqual(1);
        if (impact.kind === 'floor') {
          floorImpacts++;
        } else {
          pairImpacts++;
        }
      });

      const outcomeCounts: Record<ThrowOutcomeType, number> = {
        sheng: 0,
        xiao: 0,
        yin: 0,
        li: 0,
      };
      const faceCounts: Record<BlockFace, number> = {
        yang: 0,
        yin: 0,
        standing: 0,
      };

      try {
        for (let i = 0; i < NUM_THROWS; i++) {
          const mode = i % 2 === 0 ? 'clasp' : 'tray';
          const power = 0.2 + (0.8 * i) / (NUM_THROWS - 1);
          const floorBefore = floorImpacts;

          physics.setReadyPose(i * 0.13, power * 0.5, mode);
          const beforeThrow = physics.getTransforms();

          physics.throwBlocks(power, mode);
          expect(physics.isSettled()).toBe(false);

          // 0. Exact pose continuity on launch: no teleporting or angle snapping
          const atThrow = physics.getTransforms();
          for (let b = 0; b < 2; b++) {
            expect(atThrow[b].position.x).toBeCloseTo(beforeThrow[b].position.x, 5);
            expect(atThrow[b].position.y).toBeCloseTo(beforeThrow[b].position.y, 5);
            expect(atThrow[b].position.z).toBeCloseTo(beforeThrow[b].position.z, 5);
            expect(atThrow[b].quaternion.x).toBeCloseTo(beforeThrow[b].quaternion.x, 5);
            expect(atThrow[b].quaternion.y).toBeCloseTo(beforeThrow[b].quaternion.y, 5);
            expect(atThrow[b].quaternion.z).toBeCloseTo(beforeThrow[b].quaternion.z, 5);
            expect(atThrow[b].quaternion.w).toBeCloseTo(beforeThrow[b].quaternion.w, 5);
          }

          let steps = 0;
          while (!physics.isSettled() && steps < MAX_STEPS) {
            physics.step(STEP_DT);
            steps++;
          }

          // 1. Every throw settles cleanly within timeout
          expect(physics.isSettled()).toBe(true);

          // 2. Both blocks stay inside arena bounds with finite transforms
          const [t0, t1] = physics.getTransforms();
          for (const t of [t0, t1]) {
            expect(Number.isFinite(t.position.x)).toBe(true);
            expect(Number.isFinite(t.position.y)).toBe(true);
            expect(Number.isFinite(t.position.z)).toBe(true);
            expect(Math.abs(t.position.x)).toBeLessThanOrEqual(2.9);
            expect(Math.abs(t.position.z)).toBeLessThanOrEqual(2.4);
            expect(t.position.y).toBeGreaterThanOrEqual(-0.05);
            expect(t.position.y).toBeLessThanOrEqual(1.0);
          }

          // Every throw should hit the floor at least once
          expect(floorImpacts).toBeGreaterThan(floorBefore);

          const result = evaluateThrow(t0.quaternion, t1.quaternion);
          outcomeCounts[result.type]++;
          faceCounts[result.faces[0]]++;
          faceCounts[result.faces[1]]++;
        }
      } finally {
        physics.dispose();
      }

      console.info(
        `[PhysicsWorld.test] ${NUM_THROWS} throws (clasp+tray) | Outcomes: 聖筊=${outcomeCounts.sheng}, 笑筊=${outcomeCounts.xiao}, 陰筊=${outcomeCounts.yin}, 立筊=${outcomeCounts.li} | Faces: yang=${faceCounts.yang}, yin=${faceCounts.yin}, standing=${faceCounts.standing} | Impacts: floor=${floorImpacts}, pair=${pairImpacts}`,
      );

      // 2. Floor impact events fired across throws
      expect(floorImpacts).toBeGreaterThanOrEqual(NUM_THROWS);

      // 3. Outcomes are non-degenerate: both yang and yin faces appear reasonably
      const totalFaces = NUM_THROWS * 2;
      expect(faceCounts.yang).toBeGreaterThanOrEqual(Math.floor(totalFaces * 0.15));
      expect(faceCounts.yin).toBeGreaterThanOrEqual(Math.floor(totalFaces * 0.15));
    },
    30_000,
  );
});
