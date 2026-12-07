"use client"
// The 3D replay. The robot is loaded from its URDF and posed from the recording every frame; the
// gripper's path is drawn behind it, and each incident gets a ring where it happened.
// Everything robot-side lives in one group turned from ROS's Z-up into three.js's Y-up.
import { useEffect, useMemo, useRef, useState } from "react"
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber"
import { ContactShadows, OrbitControls } from "@react-three/drei"
import * as THREE from "three"
import { Line2 } from "three/examples/jsm/lines/Line2.js"
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js"
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js"
import URDFLoader, { type URDFJoint, type URDFLink, type URDFRobot } from "urdf-loader"
import type { OrbitControls as OrbitImpl } from "three/examples/jsm/controls/OrbitControls.js"
import { ROBOTS } from "@/lib/robots"
import { frameAt } from "@/lib/store"
import type { Analysis, Incident, Vec3 } from "@/lib/types"

export const ACCENT = "#3157ff"
const INK = "#151619"

/** Robot frame (Z up) to scene frame (Y up). */
export const toScene = (p: Vec3) => new THREE.Vector3(p[0], p[2], -p[1])

export type Shot = { focus: Vec3; close: boolean; n: number; azimuth?: number; elevation?: number; distance?: number }

export type StageProps = {
    analysis: Analysis | null
    /** Where the playhead is. Read every frame, so it can be a ref or a store. */
    getTime: () => number
    getShot: () => Shot
    incidents?: Incident[]
    selected?: string | null
    hoverJoint?: string | null
    onHoverJoint?: (j: string | null) => void
    onPickIncident?: (i: Incident) => void
    interactive?: boolean
    follow?: () => boolean
    onReady?: () => void
    onProgress?: (loaded: number, total: number) => void
    className?: string
    /** How much of the trail to show: "past" draws only up to the playhead. */
    trail?: "past" | "all" | (() => "past" | "all")
    /** Hide incident rings until the playhead reaches them. */
    reveal?: boolean
    /** Scroll-driven camera: read every frame and eased toward. Overrides shots. */
    getView?: () => View
}

/** shift moves the subject sideways on screen (fraction of width, + is right), so text can sit beside it. */
export type View = { focus: Vec3; azimuth: number; elevation: number; distance: number; shift?: number }

export default function Stage(props: StageProps) {
    const reduce = typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
    return (
        <Canvas
            className={props.className}
            dpr={[1, 2]}
            shadows={false}
            camera={{ fov: 32, near: 0.01, far: 40, position: [1.2, 0.8, 1.2] }}
            gl={{ antialias: true, powerPreference: "high-performance", alpha: true }}
            frameloop={reduce ? "demand" : "always"}
        >
            <Lights />
            {props.analysis && <World {...props} />}
            <Rig {...props} />
        </Canvas>
    )
}

function Lights() {
    return (
        <>
            <hemisphereLight args={["#fbfaf7", "#b9b6ae", 1.25]} />
            <directionalLight position={[2.5, 4, 2]} intensity={1.9} />
            <directionalLight position={[-3, 1.5, -2]} intensity={0.6} color="#dfe3ea" />
        </>
    )
}

function World(props: StageProps) {
    const a = props.analysis!
    const spec = ROBOTS[a.rec.robot]
    return (
        <>
        {/* A soft shadow under the arm: on a light bench it is what puts the robot on the ground. */}
        <ContactShadows position={[0, 0.0005, 0]} scale={spec ? spec.view.distance * 2.4 : 3} resolution={512} blur={2.2} opacity={0.55} far={0.6} color="#2a2620" frames={Infinity} />
        <group rotation={[-Math.PI / 2, 0, 0]}>
            <Robot {...props} />
            <Floor size={spec ? spec.view.distance * 1.6 : 2} />
            <SceneBoxes {...props} />
            <Trails {...props} />
            <Markers {...props} />
        </group>
        </>
    )
}

/** A quiet dotted floor, just enough to read depth. */
function Floor({ size }: { size: number }) {
    const geo = useMemo(() => {
        const step = size > 2 ? 0.1 : 0.05
        const n = Math.ceil(size / step)
        const pts: number[] = []
        for (let i = -n; i <= n; i++) for (let j = -n; j <= n; j++) {
            const x = i * step, y = j * step
            if (Math.hypot(x, y) > size) continue
            pts.push(x, y, 0)
        }
        const g = new THREE.BufferGeometry()
        g.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3))
        return g
    }, [size])
    return (
        <>
            <points geometry={geo}>
                <pointsMaterial size={1.6} sizeAttenuation={false} color={INK} transparent opacity={0.2} depthWrite={false} />
            </points>
        </>
    )
}

const robotCache = new Map<string, Promise<URDFRobot>>()

function loadRobot(key: string, src: { url?: string; text?: string }, onProgress?: (l: number, t: number) => void) {
    const hit = robotCache.get(key)
    if (hit) return hit.then((r) => r.clone(true) as URDFRobot)
    const p = new Promise<URDFRobot>((resolve, reject) => {
        const manager = new THREE.LoadingManager()
        const loader = new URDFLoader(manager)
        loader.parseCollision = false
        let robot: URDFRobot | null = null
        manager.onProgress = (_u, l, t) => onProgress?.(l, t)
        manager.onLoad = () => robot && resolve(robot)
        manager.onError = (u) => reject(new Error(`Couldn't load ${u}`))
        if (src.url) {
            loader.workingPath = src.url.slice(0, src.url.lastIndexOf("/") + 1)
            loader.load(src.url, (r) => {
                robot = r
            }, undefined, reject)
        } else {
            // A robot we don't have meshes for: draw its skeleton instead.
            loader.loadMeshCb = (_url, _m, done) => done(new THREE.Object3D())
            robot = loader.parse(src.text!)
            skeleton(robot)
            resolve(robot)
        }
    })
    robotCache.set(key, p)
    return p
}

/** Bones between joint origins, and a bead at each joint. */
function skeleton(robot: URDFRobot) {
    const mat = new THREE.MeshStandardMaterial({ color: "#d9d6cf", roughness: 0.6 })
    const bead = new THREE.SphereGeometry(0.018, 20, 14)
    robot.traverse((o) => {
        const j = o as URDFJoint
        if (!j.isURDFJoint) return
        const parent = j.parent
        if (!parent) return
        const len = j.position.length()
        if (len > 1e-4) {
            const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, len, 12), mat)
            rod.position.copy(j.position).multiplyScalar(0.5)
            rod.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), j.position.clone().normalize())
            parent.add(rod)
        }
        if (j.jointType !== "fixed") {
            const b = new THREE.Mesh(bead, mat)
            b.position.copy(j.position)
            parent.add(b)
        }
    })
}

function Robot(props: StageProps) {
    const a = props.analysis!
    const [robot, setRobot] = useState<URDFRobot | null>(null)
    const spec = ROBOTS[a.rec.robot]
    const mats = useMemo(
        () => ({
            body: new THREE.MeshStandardMaterial({ color: spec?.colour ?? "#d9d6cf", roughness: 0.55, metalness: 0.05 }),
            dark: new THREE.MeshStandardMaterial({ color: "#25272b", roughness: 0.6, metalness: 0.2 }),
            hot: new THREE.MeshStandardMaterial({ color: ACCENT, roughness: 0.5 }),
        }),
        [spec?.colour],
    )
    const key = spec ? spec.urdf : `urdf:${a.rec.id}`
    const ready = useRef(props.onReady)
    ready.current = props.onReady
    const progress = useRef(props.onProgress)
    progress.current = props.onProgress

    useEffect(() => {
        let live = true
        loadRobot(key, spec ? { url: spec.urdf } : { text: a.rec.urdf }, (l, t) => progress.current?.(l, t))
            .then((r) => {
                if (!live) return
                r.traverse((o) => {
                    const m = o as THREE.Mesh
                    if (!m.isMesh) return
                    // Servos and fixings dark, printed or cast parts light: reads like the real thing.
                    const node = ((m.parent as { urdfNode?: Element })?.urdfNode ?? (m.parent?.parent as { urdfNode?: Element })?.urdfNode) as Element | undefined
                    const file = node?.querySelector?.("mesh")?.getAttribute("filename") ?? ""
                    const darkPart = /sts3215|motor|d405|gripper_bar|wormseye/i.test(file)
                    m.material = darkPart ? mats.dark : mats.body
                    m.userData.base = m.material
                })
                setRobot(r)
                ready.current?.()
            })
            .catch(() => ready.current?.())
        return () => {
            live = false
        }
    }, [key, a.rec.urdf, spec, mats])

    // Pose the robot from the recording, blending between the two nearest frames.
    const values = useRef<Record<string, number>>({})
    useFrame(() => {
        if (!robot) return
        const { t, q, joints } = a.rec
        const time = props.getTime()
        const f = frameAt(t, time)
        const g = Math.min(t.length - 1, f + 1)
        const k = g > f ? Math.min(1, Math.max(0, (time - t[f]) / (t[g] - t[f]))) : 0
        const n = joints.length
        for (let j = 0; j < n; j++) values.current[joints[j]] = q[f * n + j] + (q[g * n + j] - q[f * n + j]) * k
        robot.setJointValues(values.current)
    })

    // Light up the link a hovered joint moves.
    useEffect(() => {
        if (!robot) return
        robot.traverse((o) => {
            const m = o as THREE.Mesh
            if (m.isMesh && m.userData.base) m.material = m.userData.base
        })
        const j = props.hoverJoint ? robot.joints[props.hoverJoint] : null
        if (!j) return
        const child = j.children.find((c) => (c as URDFLink).isURDFLink)
        child?.children.forEach((c) => {
            if ((c as URDFJoint).isURDFJoint) return
            c.traverse((o) => {
                const m = o as THREE.Mesh
                if (m.isMesh) m.material = mats.hot
            })
        })
    }, [robot, props.hoverJoint, mats])

    const over = (e: ThreeEvent<PointerEvent>) => {
        if (!props.onHoverJoint) return
        e.stopPropagation()
        let o: THREE.Object3D | null = e.object
        while (o && !(o as URDFLink).isURDFLink) o = o.parent
        const joint = o?.parent as URDFJoint | undefined
        if (joint?.isURDFJoint && joint.jointType !== "fixed") props.onHoverJoint(joint.name)
        else props.onHoverJoint(null)
    }

    if (!robot) return null
    return <primitive object={robot} onPointerMove={props.interactive ? over : undefined} onPointerOut={props.interactive ? () => props.onHoverJoint?.(null) : undefined} />
}

function SceneBoxes(props: StageProps) {
    const a = props.analysis!
    const cube = useRef<THREE.Mesh>(null)
    useFrame(() => {
        const tg = a.rec.target
        if (!tg || !cube.current) return
        const f = frameAt(a.rec.t, props.getTime())
        cube.current.position.set(tg[f * 3], tg[f * 3 + 1], tg[f * 3 + 2])
    })
    return (
        <>
            {a.rec.scene
                .filter((b) => b.kind === "obstacle")
                .map((b) => (
                    <group key={b.name} position={b.center}>
                        <mesh>
                            <boxGeometry args={b.size} />
                            <meshStandardMaterial color="#d6d3cc" roughness={0.9} transparent opacity={0.55} depthWrite={false} />
                        </mesh>
                        <lineSegments>
                            <edgesGeometry args={[new THREE.BoxGeometry(...b.size)]} />
                            <lineBasicMaterial color={INK} transparent opacity={0.4} />
                        </lineSegments>
                    </group>
                ))}
            {a.rec.scene
                .filter((b) => b.kind === "target")
                .map((b) => (
                    <mesh key={b.name} ref={cube} position={b.center}>
                        <boxGeometry args={b.size} />
                        <meshStandardMaterial color="#5b5d62" roughness={0.55} />
                    </mesh>
                ))}
        </>
    )
}

/** The gripper's path: the whole route faint, the part already travelled drawn solid. */
function Trails(props: StageProps) {
    const a = props.analysis!
    const { size } = useThree()
    const lines = useMemo(
        () =>
            a.ee.map((e) => {
                const g = new THREE.BufferGeometry()
                g.setAttribute("position", new THREE.BufferAttribute(e.pos, 3))
                const all = new THREE.Line(g, new THREE.LineBasicMaterial({ color: INK, transparent: true, opacity: 0.18, depthWrite: false }))
                const lg = new LineGeometry()
                lg.setPositions(Array.from(e.pos))
                const lm = new LineMaterial({ color: INK, linewidth: 1.5, transparent: true, opacity: 0.9, depthWrite: false })
                const past = new Line2(lg, lm)
                const tip = new THREE.Mesh(new THREE.SphereGeometry(0.0045, 16, 12), new THREE.MeshBasicMaterial({ color: INK }))
                return { all, past, lg, lm, tip, pos: e.pos }
            }),
        [a],
    )
    useEffect(
        () => () =>
            lines.forEach((l) => {
                l.all.geometry.dispose()
                l.lg.dispose()
                l.lm.dispose()
            }),
        [lines],
    )
    useFrame(() => {
        const f = frameAt(a.rec.t, props.getTime())
        const mode = typeof props.trail === "function" ? props.trail() : props.trail
        for (const l of lines) {
            l.lm.resolution.set(size.width, size.height)
            l.lg.instanceCount = Math.max(0, f)
            l.all.visible = mode !== "past"
            l.tip.position.set(l.pos[f * 3], l.pos[f * 3 + 1], l.pos[f * 3 + 2])
        }
    })
    return (
        <>
            {lines.map((l, i) => (
                <group key={i}>
                    <primitive object={l.all} />
                    <primitive object={l.past} />
                    <primitive object={l.tip} />
                </group>
            ))}
        </>
    )
}

/** A flat ring on each incident, facing the camera. The selected one fills in. */
function Markers(props: StageProps) {
    const list = props.incidents ?? props.analysis!.incidents
    return (
        <>
            {list.map((inc) => (
                <Marker key={inc.id} inc={inc} on={props.selected === inc.id} getTime={props.getTime} onPick={props.onPickIncident} reveal={props.reveal} />
            ))}
        </>
    )
}

const _pq = new THREE.Quaternion()

function Marker({ inc, on, getTime, onPick, reveal }: { inc: Incident; on: boolean; getTime: () => number; onPick?: (i: Incident) => void; reveal?: boolean }) {
    const g = useRef<THREE.Group>(null)
    const ring = useRef<THREE.Mesh>(null)
    const dot = useRef<THREE.Mesh>(null)
    const { camera } = useThree()
    useFrame((_, dt) => {
        if (!g.current) return
        // Face the camera. The ring lives inside the Z-up robot group, so undo that group's turn first.
        g.current.parent!.getWorldQuaternion(_pq)
        g.current.quaternion.copy(_pq.invert().multiply(camera.quaternion))
        // Show once the playhead has reached the moment, so replay reveals them in order.
        const shown = getTime() >= inc.t0 - 0.05 ? 1 : reveal ? 0 : 0.25
        const target = on ? 1.35 : shown === 1 ? 1 : 0.7
        g.current.scale.lerp(new THREE.Vector3(target, target, target), 1 - Math.exp(-dt * 10))
        const m = ring.current!.material as THREE.MeshBasicMaterial
        m.opacity += (shown * 0.95 - m.opacity) * (1 - Math.exp(-dt * 8))
        ;(dot.current!.material as THREE.MeshBasicMaterial).opacity = on ? m.opacity : 0
    })
    return (
        <group position={inc.focus}>
            <group ref={g}>
                <mesh ref={ring} onClick={onPick ? (e) => (e.stopPropagation(), onPick(inc)) : undefined}>
                    <ringGeometry args={[0.014, 0.019, 40]} />
                    <meshBasicMaterial color={ACCENT} transparent opacity={0} depthTest={false} side={THREE.DoubleSide} />
                </mesh>
                <mesh ref={dot}>
                    <circleGeometry args={[0.007, 24]} />
                    <meshBasicMaterial color={ACCENT} transparent opacity={0} depthTest={false} />
                </mesh>
            </group>
        </group>
    )
}

/** The camera eases to each new shot; between shots the user can orbit freely. */
function Rig(props: StageProps) {
    const controls = useRef<OrbitImpl>(null)
    const { camera, size } = useThree()
    const last = useRef(-1)
    const goal = useRef<{ target: THREE.Vector3; pos: THREE.Vector3 } | null>(null)
    const own = useRef(new THREE.Vector3())
    const shift = useRef(0)
    const spec = props.analysis ? ROBOTS[props.analysis.rec.robot] : undefined
    const base = spec?.view.distance ?? 1.2
    const narrow = size.width < 640

    useFrame((_, dt) => {
        const shot = props.getShot()
        const target = controls.current?.target ?? own.current
        if (shot.n !== last.current) {
            last.current = shot.n
            const focus = toScene(shot.focus)
            const dist = (shot.distance ?? (shot.close ? base * 0.55 : base)) * (narrow ? 1.45 : 1)
            // Keep roughly the current angle unless the shot asks for one, so moves feel continuous.
            const off = camera.position.clone().sub(target)
            // Wide shots look at the arm from its side and a little in front, so reaching reads left to right.
            const az = shot.azimuth ?? (shot.close ? Math.atan2(off.x, off.z) : (spec?.view.azimuth ?? 0.5))
            const el = shot.elevation ?? (shot.close ? 0.4 : 0.36)
            const pos = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(dist).add(focus)
            goal.current = { target: focus, pos }
        }
        if (props.follow?.() && props.analysis?.ee[0]) {
            const e = props.analysis.ee[0]
            const f = frameAt(props.analysis.rec.t, props.getTime())
            const p = toScene([e.pos[f * 3], e.pos[f * 3 + 1], e.pos[f * 3 + 2]])
            const k = 1 - Math.exp(-dt * 4)
            const delta = p.clone().sub(target).multiplyScalar(k)
            target.add(delta)
            camera.position.add(delta)
        }
        if (props.getView) {
            const v = props.getView()
            const focus = toScene(v.focus)
            const d = v.distance * (narrow ? 1.5 : 1)
            const pos = new THREE.Vector3(Math.sin(v.azimuth) * Math.cos(v.elevation), Math.sin(v.elevation), Math.cos(v.azimuth) * Math.cos(v.elevation)).multiplyScalar(d).add(focus)
            goal.current = { target: focus, pos }
            const want = narrow ? 0 : (v.shift ?? 0)
            shift.current += (want - shift.current) * (1 - Math.exp(-dt * 2))
            const cam = camera as THREE.PerspectiveCamera
            const lift = narrow ? 0.14 : 0
            if (Math.abs(shift.current) > 1e-4 || lift) cam.setViewOffset(size.width, size.height, -shift.current * size.width, lift * size.height, size.width, size.height)
            else cam.clearViewOffset()
        }
        const gl = goal.current
        if (gl) {
            // Scroll-driven views glide a little slower than clicked shots, so the camera never jerks with the wheel.
            const k = 1 - Math.exp(-dt * (props.getView ? 2.2 : 3.2))
            target.lerp(gl.target, k)
            camera.position.lerp(gl.pos, k)
            if (camera.position.distanceTo(gl.pos) < 1e-3 && target.distanceTo(gl.target) < 1e-3) goal.current = null
        }
        if (!controls.current) camera.lookAt(target)
        controls.current?.update()
    })

    if (!props.interactive) return null
    return (
        <OrbitControls
            ref={controls as never}
            makeDefault
            enableDamping
            dampingFactor={0.08}
            minDistance={0.15}
            maxDistance={base * 3}
            maxPolarAngle={Math.PI / 2 - 0.04}
            onStart={() => (goal.current = null)}
        />
    )
}
