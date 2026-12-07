# Robot black box: brief

A flight recorder for robots. Drop in a recording (ROS bag / MCAP, or a bundled sample) and see the robot replayed in 3D. The timeline marks the moments something went wrong, the camera flies to each one, and a plain sentence explains what happened.

## The problem
When a robot arm or mobile robot fails, teams dig through huge logs of joint, sensor and camera data. Foxglove and Rerun show the data but don't point at the failure or explain it.

## What it does
- Load a recording: MCAP/ROS 2 bag in the browser (no upload, parsed locally in a worker) or one of 3 bundled public samples.
- 3D replay: robot model from its URDF, joints animated, point clouds / camera frames, trail of the end-effector.
- Incident detection (rule-based, transparent): joint near limit, velocity/torque spike, near-collision (distance to scene geometry), sudden stop, gripper timing mismatch, localization jump. Each rule is explained in the UI.
- Timeline scrubber with incident markers; click an incident and the camera flies there, slow-motion replay, explanation card ("the gripper closed 0.3 s before the object arrived").
- Export a short incident report (shareable link / PDF).

## Design and motion (no compromises)
- Same bar as Zenith: minimal, real, no decorative gradients, one accent colour, alternating layouts, Lenis smooth scroll, GSAP ScrollTrigger timelines, pinned story beats, strong preloader and logo.
- Landing page tells a story: a robot fails → scroll rewinds the failure in 3D → the black box finds the moment.
- The app itself: dark instrument-panel feel, smooth camera moves, spring-based panels, hover-to-inspect joints.

## Stack
Next.js 15, React 19, Tailwind 4, three.js / react-three-fiber, urdf-loader, @mcap/core, GSAP + ScrollTrigger, Lenis. No API keys. Deploy on Vercel at a manasworks.space subdomain.

## Plan
1. Find 2-3 free public robot recordings + URDFs (arm and mobile robot) that we can bundle.
2. Data layer: MCAP parsing in a worker, a time-indexed store.
3. 3D replay + timeline.
4. Incident rules + explanation cards.
5. Landing page story + preloader + logo.
6. Check desktop and phone, README with screenshots, deploy, add to the GitHub profile README.

Pairs with AegisTrace: both are tools for understanding why autonomous systems fail.

## Progress
- [x] Project set up (Next.js 15, three.js, urdf-loader, @mcap/core, GSAP, Lenis), runs on port 3003
- [x] Step 1: bundled ALOHA sim (MIT, 23 eps) and SO-101 pick-place (Apache-2.0, 50 eps) joint data, plus a scripted SO-101 MCAP with four staged failures; SO-101 and ViperX URDFs with decimated meshes
- [x] Step 2: MCAP (CDR/JSON JointState, zstd/lz4) and LeRobot parquet parsing in a worker, zustand store
- [x] Step 3: 3D replay with urdf-loader, gripper trail, camera shots, scrubber, speeds, follow mode
- [x] Step 4: six transparent rules, timeline markers, fly-to + slow replay, explanation cards, copy link, markdown report; 15 unit tests against the staged truth
- [x] Step 5: landing story (fail, rewind, found, rules, your data), logo, preloader tied to real loading, Lenis + ScrollTrigger
- [x] Step 6: checked at 1440 and 375, README with screenshots, deploy
