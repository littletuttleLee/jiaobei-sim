import RAPIER from '@dimforge/rapier3d-compat';

export type HoldMode = 'clasp' | 'tray';

export interface BodyTransform {
  position: { x: number; y: number; z: number };
  quaternion: { x: number; y: number; z: number; w: number };
}

export interface CollisionImpact {
  kind: 'floor' | 'pair';
  intensity: number;
}

const FIXED_DT = 1 / 120;
const MAX_STEP_DT = 0.05;
const GRAVITY_Y = -24.0;

const MIN_THROW_TIME = 0.35;
const SETTLE_HOLD_TIME = 0.42;
const MAX_THROW_TIME = 6.0;
const LINEAR_SETTLE_SPEED = 0.04;
const ANGULAR_SETTLE_SPEED = 0.12;
const IMPACT_MIN_INTENSITY = 0.04;

// Jiaobei flat face sits at local y = -0.055
const BLOCK_FLAT_OFFSET_Y = 0.055;

interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

function eulerXYZToQuat(rx: number, ry: number, rz: number): Quat {
  const cx = Math.cos(rx * 0.5);
  const sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5);
  const sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5);
  const sz = Math.sin(rz * 0.5);

  return {
    x: sx * cy * cz + cx * sy * sz,
    y: cx * sy * cz - sx * cy * sz,
    z: cx * cy * sz + sx * sy * cz,
    w: cx * cy * cz - sx * sy * sz,
  };
}

function mulQuat(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

function rotateVecByQuat(
  v: { x: number; y: number; z: number },
  q: Quat,
): { x: number; y: number; z: number } {
  const tx = 2 * (q.y * v.z - q.z * v.y);
  const ty = 2 * (q.z * v.x - q.x * v.z);
  const tz = 2 * (q.x * v.y - q.y * v.x);
  return {
    x: v.x + q.w * tx + (q.y * tz - q.z * ty),
    y: v.y + q.w * ty + (q.z * tx - q.x * tz),
    z: v.z + q.w * tz + (q.x * ty - q.y * tx),
  };
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randSign(): number {
  return Math.random() < 0.5 ? -1 : 1;
}

export class PhysicsWorld {
  private static initPromise: Promise<void> | null = null;

  private readonly world: RAPIER.World;
  private readonly eventQueue: RAPIER.EventQueue;
  private readonly bodies: [RAPIER.RigidBody, RAPIER.RigidBody];
  private readonly colliderToBlock = new Map<number, 0 | 1>();

  private onImpact: ((impact: CollisionImpact) => void) | null = null;
  private accumulator = 0;
  private isThrowing = false;
  private settled = false;
  private throwElapsed = 0;
  private stillElapsed = 0;
  private disposed = false;
  private currentHoldMode: HoldMode = 'clasp';
  private trayTransform: BodyTransform = {
    position: { x: 0, y: 1.48, z: 1.15 },
    quaternion: { x: 0, y: 0, z: 0, w: 1 },
  };

  private constructor(
    world: RAPIER.World,
    eventQueue: RAPIER.EventQueue,
    bodies: [RAPIER.RigidBody, RAPIER.RigidBody],
    colliderToBlock: Map<number, 0 | 1>,
  ) {
    this.world = world;
    this.eventQueue = eventQueue;
    this.bodies = bodies;
    this.colliderToBlock = colliderToBlock;
  }

  static async create(hullSegments: Float32Array[]): Promise<PhysicsWorld> {
    if (!PhysicsWorld.initPromise) {
      PhysicsWorld.initPromise = RAPIER.init();
    }
    await PhysicsWorld.initPromise;

    const world = new RAPIER.World({ x: 0, y: GRAVITY_Y, z: 0 });
    world.timestep = FIXED_DT;
    const eventQueue = new RAPIER.EventQueue(true);

    // Static temple floor (top surface at y = 0)
    const floorDesc = RAPIER.ColliderDesc.cuboid(6.0, 0.5, 6.0)
      .setTranslation(0, -0.5, 0)
      .setRestitution(0.28)
      .setFriction(0.48);
    world.createCollider(floorDesc);

    // 4 invisible perimeter walls keeping blocks inside x in [-2.7, 2.7], z in [-2.2, 2.2]
    const wallSpecs: Array<{
      hx: number;
      hy: number;
      hz: number;
      tx: number;
      ty: number;
      tz: number;
    }> = [
      { hx: 0.1, hy: 3.0, hz: 2.5, tx: 2.8, ty: 3.0, tz: 0 },
      { hx: 0.1, hy: 3.0, hz: 2.5, tx: -2.8, ty: 3.0, tz: 0 },
      { hx: 2.9, hy: 3.0, hz: 0.1, tx: 0, ty: 3.0, tz: 2.3 },
      { hx: 2.9, hy: 3.0, hz: 0.1, tx: 0, ty: 3.0, tz: -2.3 },
    ];

    for (const w of wallSpecs) {
      const wallDesc = RAPIER.ColliderDesc.cuboid(w.hx, w.hy, w.hz)
        .setTranslation(w.tx, w.ty, w.tz)
        .setRestitution(0.35)
        .setFriction(0.3);
      world.createCollider(wallDesc);
    }

    const colliderToBlock = new Map<number, 0 | 1>();

    const createBlockBody = (index: 0 | 1): RAPIER.RigidBody => {
      const startX = index === 0 ? -0.064 : 0.064;
      const bodyDesc = RAPIER.RigidBodyDesc.dynamic()
        .setTranslation(startX, 1.65, 1.15)
        .setLinearDamping(0.12)
        .setAngularDamping(0.35)
        .setCcdEnabled(true);
      const body = world.createRigidBody(bodyDesc);

      let createdCount = 0;
      for (const seg of hullSegments) {
        const colDesc = RAPIER.ColliderDesc.convexHull(seg);
        if (!colDesc) continue;
        colDesc
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setDensity(1.2)
          .setRestitution(0.3)
          .setFriction(0.46);
        const col = world.createCollider(colDesc, body);
        colliderToBlock.set(col.handle, index);
        createdCount++;
      }

      // Defensive fallback if hullSegments had no valid hulls
      if (createdCount === 0) {
        const fallback = RAPIER.ColliderDesc.cuboid(0.575, 0.0875, 0.22)
          .setActiveEvents(RAPIER.ActiveEvents.CONTACT_FORCE_EVENTS)
          .setDensity(1.2)
          .setRestitution(0.3)
          .setFriction(0.46);
        const col = world.createCollider(fallback, body);
        colliderToBlock.set(col.handle, index);
      }

      return body;
    };

    const body0 = createBlockBody(0);
    const body1 = createBlockBody(1);

    const instance = new PhysicsWorld(
      world,
      eventQueue,
      [body0, body1],
      colliderToBlock,
    );
    instance.setReadyPose(0, 0, 'clasp');
    return instance;
  }

  setOnImpact(cb: (impact: CollisionImpact) => void): void {
    this.onImpact = cb;
  }

  getTrayTransform(): BodyTransform {
    return {
      position: { ...this.trayTransform.position },
      quaternion: { ...this.trayTransform.quaternion },
    };
  }

  setReadyPose(timeSec: number, chargeLevel: number, mode: HoldMode = this.currentHoldMode): void {
    if (this.disposed) return;

    this.currentHoldMode = mode;
    const charge = Math.max(0, Math.min(1, chargeLevel));
    this.isThrowing = false;
    this.settled = false;
    this.throwElapsed = 0;
    this.stillElapsed = 0;

    const bobY = Math.sin(timeSec * 2.4) * 0.028;
    const dipY = -charge * 0.09;
    const pullbackZ = charge * 0.22;

    const shakeAmp = charge * charge * 0.016;
    const shakeX = Math.sin(timeSec * 43.0) * shakeAmp;
    const shakeY = Math.cos(timeSec * 51.0) * shakeAmp;
    const shakeZ = Math.sin(timeSec * 37.0) * shakeAmp * 0.6;

    const poses: Array<{ pos: { x: number; y: number; z: number }; rot: Quat }> = [];

    if (mode === 'clasp') {
      // 「筊對著拿」: both blocks vertical, flat faces pressed facing each other, domed backs outward left/right
      const center = {
        x: shakeX,
        y: 1.62 + bobY + dipY + shakeY,
        z: 1.05 + pullbackZ + shakeZ,
      };
      const swayZ = Math.sin(timeSec * 1.5) * 0.03;
      // Gentle forward tilt & slight yaw so the viewer clearly sees both domed faces and the center seam
      const groupRot = eulerXYZToQuat(-0.22 + charge * 0.14, 0.22 + swayZ, swayZ * 0.6);
      const halfGap = 0.064 - charge * 0.005;

      const localLeftPos = { x: -halfGap, y: 0, z: 0 };
      const localRightPos = { x: halfGap, y: 0, z: 0 };
      const worldLeftOff = rotateVecByQuat(localLeftPos, groupRot);
      const worldRightOff = rotateVecByQuat(localRightPos, groupRot);

      // Left block: Rz(+pi/2) -> length along +Y, flat face normal (-Y) -> +X (toward center), dome (+Y) -> -X (outward)
      // Right block: Rz(-pi/2) -> length along -Y, flat face normal (-Y) -> -X (toward center), dome (+Y) -> +X (outward)
      const leftLocalRot = eulerXYZToQuat(0, 0, Math.PI * 0.5);
      const rightLocalRot = eulerXYZToQuat(0, 0, -Math.PI * 0.5);

      poses.push(
        {
          pos: {
            x: center.x + worldLeftOff.x,
            y: center.y + worldLeftOff.y,
            z: center.z + worldLeftOff.z,
          },
          rot: mulQuat(groupRot, leftLocalRot),
        },
        {
          pos: {
            x: center.x + worldRightOff.x,
            y: center.y + worldRightOff.y,
            z: center.z + worldRightOff.z,
          },
          rot: mulQuat(groupRot, rightLocalRot),
        },
      );
    } else {
      // 「盤上捧筊」: wooden offering tray holding both Jiaobei flat-side down, dome-side up,
      // side-by-side in "( )" crescent arrangement (concave inner arcs facing each other)
      const trayCenter = {
        x: shakeX,
        y: 1.44 + bobY + dipY + shakeY,
        z: 1.02 + pullbackZ + shakeZ,
      };
      const swayRoll = Math.sin(timeSec * 1.5) * 0.025;
      // Slight tilt toward viewer so the tray dish and both red crescents display clearly
      const trayRot = eulerXYZToQuat(0.18 + charge * 0.14, 0, swayRoll);

      this.trayTransform = {
        position: trayCenter,
        quaternion: trayRot,
      };

      // Tray inner surface sits at local y = 0.024 above tray origin
      const blockLocalY = 0.024 + BLOCK_FLAT_OFFSET_Y;
      const sideOffset = 0.27;

      const localLeftPos = { x: -sideOffset, y: blockLocalY, z: 0 };
      const localRightPos = { x: sideOffset, y: blockLocalY, z: 0 };
      const worldLeftOff = rotateVecByQuat(localLeftPos, trayRot);
      const worldRightOff = rotateVecByQuat(localRightPos, trayRot);

      // Left block: Ry(-pi/2) -> length along Z, dome UP (+Y), outer arc LEFT (-X), inner concave RIGHT (+X)
      // Right block: Ry(+pi/2) -> length along Z, dome UP (+Y), outer arc RIGHT (+X), inner concave LEFT (-X)
      const leftLocalRot = eulerXYZToQuat(0, -Math.PI * 0.5 + 0.05, 0);
      const rightLocalRot = eulerXYZToQuat(0, Math.PI * 0.5 - 0.05, 0);

      poses.push(
        {
          pos: {
            x: trayCenter.x + worldLeftOff.x,
            y: trayCenter.y + worldLeftOff.y,
            z: trayCenter.z + worldLeftOff.z,
          },
          rot: mulQuat(trayRot, leftLocalRot),
        },
        {
          pos: {
            x: trayCenter.x + worldRightOff.x,
            y: trayCenter.y + worldRightOff.y,
            z: trayCenter.z + worldRightOff.z,
          },
          rot: mulQuat(trayRot, rightLocalRot),
        },
      );
    }

    for (let i = 0; i < 2; i++) {
      const body = this.bodies[i];
      if (body.bodyType() !== RAPIER.RigidBodyType.KinematicPositionBased) {
        body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
      }
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      body.setTranslation(poses[i].pos, true);
      body.setRotation(poses[i].rot, true);
      body.setNextKinematicTranslation(poses[i].pos);
      body.setNextKinematicRotation(poses[i].rot);
    }
  }

  throwBlocks(power: number, mode: HoldMode = this.currentHoldMode): void {
    if (this.disposed) return;

    this.currentHoldMode = mode;
    const p = Math.max(0, Math.min(1, power));
    this.isThrowing = true;
    this.settled = false;
    this.throwElapsed = 0;
    this.stillElapsed = 0;

    const launchSpreadX = 0.26;
    const launchY = mode === 'clasp' ? 1.65 : 1.54;

    for (let i = 0; i < 2; i++) {
      const body = this.bodies[i];
      const side = i === 0 ? -1 : 1;

      if (body.bodyType() !== RAPIER.RigidBodyType.Dynamic) {
        body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      }

      const pos = {
        x: side * launchSpreadX + randRange(-0.03, 0.03),
        y: launchY + randRange(-0.03, 0.04),
        z: 1.02 + randRange(-0.04, 0.04),
      };

      // Randomize initial orientation fully so flat-up vs dome-up has no start bias
      const baseFlip = Math.random() < 0.5 ? 0 : Math.PI;
      const rot = eulerXYZToQuat(
        baseFlip + randRange(-0.75, 0.75),
        randRange(-Math.PI, Math.PI),
        randRange(-0.75, 0.75),
      );

      body.setTranslation(pos, true);
      body.setRotation(rot, true);

      // Natural upward & forward arc scaled by throw power
      const vx = side * randRange(0.05, 0.55) + randRange(-0.24, 0.24);
      const vy = 2.7 + p * 3.1 + randRange(-0.3, 0.4);
      const vz = -(1.45 + p * 2.15 + randRange(-0.35, 0.35));

      // Vigorous tumble & spin around all axes
      const spinScale = 0.78 + p * 0.75;
      const wx = randSign() * randRange(5.5, 11.5) * spinScale;
      const wy = randRange(-9.5, 9.5) * spinScale;
      const wz = randSign() * randRange(4.8, 10.5) * spinScale;

      body.setLinvel({ x: vx, y: vy, z: vz }, true);
      body.setAngvel({ x: wx, y: wy, z: wz }, true);
      body.wakeUp();
    }
  }

  step(dt: number): void {
    if (this.disposed) return;

    const clampedDt = Math.min(Math.max(dt, 0), MAX_STEP_DT);
    this.accumulator += clampedDt;

    while (this.accumulator >= FIXED_DT) {
      this.world.step(this.eventQueue);
      this.drainContactForces();

      if (this.isThrowing && !this.settled) {
        this.throwElapsed += FIXED_DT;
        this.updateSettling();
      }

      this.accumulator -= FIXED_DT;
    }
  }

  getTransforms(): [BodyTransform, BodyTransform] {
    return [this.readBodyTransform(this.bodies[0]), this.readBodyTransform(this.bodies[1])];
  }

  isSettled(): boolean {
    return this.settled;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onImpact = null;
    this.eventQueue.free();
    this.world.free();
  }

  private readBodyTransform(body: RAPIER.RigidBody): BodyTransform {
    const t = body.translation();
    const r = body.rotation();
    return {
      position: { x: t.x, y: t.y, z: t.z },
      quaternion: { x: r.x, y: r.y, z: r.z, w: r.w },
    };
  }

  private updateSettling(): void {
    if (this.throwElapsed >= MAX_THROW_TIME) {
      this.settled = true;
      this.isThrowing = false;
      return;
    }

    if (this.throwElapsed < MIN_THROW_TIME) {
      return;
    }

    let bothStill = true;
    for (let i = 0; i < 2; i++) {
      const lv = this.bodies[i].linvel();
      const av = this.bodies[i].angvel();
      const linSpeed = Math.hypot(lv.x, lv.y, lv.z);
      const angSpeed = Math.hypot(av.x, av.y, av.z);
      if (linSpeed >= LINEAR_SETTLE_SPEED || angSpeed >= ANGULAR_SETTLE_SPEED) {
        bothStill = false;
        break;
      }
    }

    if (bothStill) {
      this.stillElapsed += FIXED_DT;
      if (this.stillElapsed >= SETTLE_HOLD_TIME) {
        this.settled = true;
        this.isThrowing = false;
      }
    } else {
      this.stillElapsed = 0;
    }
  }

  private drainContactForces(): void {
    if (!this.onImpact) {
      this.eventQueue.drainContactForceEvents(() => {});
      return;
    }

    const cb = this.onImpact;
    const blockMass = Math.max(this.bodies[0].mass(), 0.03);
    const weight = blockMass * Math.abs(GRAVITY_Y);

    this.eventQueue.drainContactForceEvents((event) => {
      const h1 = event.collider1();
      const h2 = event.collider2();
      const b1 = this.colliderToBlock.get(h1);
      const b2 = this.colliderToBlock.get(h2);

      if (b1 === undefined && b2 === undefined) {
        return;
      }

      const kind: 'floor' | 'pair' =
        b1 !== undefined && b2 !== undefined && b1 !== b2 ? 'pair' : 'floor';

      // Ignore static resting contacts where the involved block is essentially motionless
      const activeIdx = b1 !== undefined ? b1 : (b2 as 0 | 1);
      const lv = this.bodies[activeIdx].linvel();
      const av = this.bodies[activeIdx].angvel();
      const speed = Math.hypot(lv.x, lv.y, lv.z) + Math.hypot(av.x, av.y, av.z) * 0.25;
      if (speed < 0.14) {
        return;
      }

      const force = event.totalForceMagnitude();
      const baseline = kind === 'pair' ? weight * 0.55 : weight * 1.65;
      const maxForce = kind === 'pair' ? weight * 22.0 : weight * 32.0;

      if (force <= baseline) {
        return;
      }

      const normalized = Math.min(1, (force - baseline) / (maxForce - baseline));
      const intensity = Math.pow(normalized, 0.72);

      if (intensity > IMPACT_MIN_INTENSITY) {
        cb({ kind, intensity });
      }
    });
  }
}
