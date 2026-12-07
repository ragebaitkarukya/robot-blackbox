<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg">
    <img src="docs/media/logo-light.svg" alt="" width="44">
  </picture><br>
  <b>Black Box</b><br>
  A flight recorder for robots. Drop in a recording, watch it in 3D, and see the exact second it went wrong.
</p>

<p align="center">
  <a href="https://blackbox.manasworks.space">Live site</a> ·
  <a href="#what-it-looks-for">The rules</a> ·
  <a href="#formats">Formats</a> ·
  <a href="#running-it-locally">Run it</a> ·
  <a href="#data">Data</a>
</p>

<p align="center">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15-07080a?style=flat-square">
  <img alt="three.js" src="https://img.shields.io/badge/three.js-react--three--fiber-07080a?style=flat-square">
  <img alt="MCAP and LeRobot" src="https://img.shields.io/badge/reads-MCAP_·_LeRobot-07080a?style=flat-square">
  <img alt="GSAP" src="https://img.shields.io/badge/motion-GSAP_ScrollTrigger-ff5a1f?style=flat-square">
  <img alt="No uploads" src="https://img.shields.io/badge/uploads-none-ff5a1f?style=flat-square">
</p>

<p align="center">
  <img src="docs/media/hero.jpg" alt="The landing page: an SO-101 arm in 3D next to the line 'Find the second your robot went wrong.'" width="100%">
</p>

---

When a robot arm does something odd, what you usually have afterwards is a log file. Thousands of rows of joint angles, fifty a second. The answer is in there somewhere, but nobody reads it row by row.

Black Box rebuilds the run in 3D from that log, using the robot's own model (its URDF), and plays it back with a timeline you can scrub. While it loads, it checks the run against six plain rules: a joint pinned at its stop, a joint that suddenly spun too fast, a gripper that stopped dead, a gripper that passed too close to something, a gripper that closed before the object was there, a joint that couldn't keep up with its command. Every hit becomes a marker on the timeline. Click one and the camera flies to it, rewinds a little and plays the moment back at quarter speed, with a card that says what happened in a sentence and the numbers behind it.

Everything runs in your browser. Files you open are parsed in a Web Worker and never uploaded anywhere.

## The landing page

The front page tells one story in four beats, with the same 3D arm behind the text the whole way down.

1. **It fails.** A scripted SO-101 session plays out as you scroll, ending with the arm frozen mid-swing. The raw `/joint_states` rows tick by in the corner.
2. **Play it backwards.** Scrolling on rewinds the run, rebuilt joint by joint from the log.
3. **The black box found.** Four cards, one per incident, each with its own camera shot.
4. **How it decides, and your data.** The six rules in full, then what formats it reads and where your file goes (nowhere).

<table>
  <tr>
    <td width="50%"><img src="docs/media/fail.jpg" alt="The fail beat: 'Twelve seconds in, it froze mid-swing.' with the arm stopped and raw joint rows below"></td>
    <td width="50%"><img src="docs/media/rewind.jpg" alt="The rewind beat: the run playing backwards with a timecode"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/found-2.jpg" alt="Incident card: Gripper brushed past the fixture, 1.5 cm clearance"></td>
    <td width="50%"><img src="docs/media/found-3.jpg" alt="Incident card: Wrist pitch ran out of travel, with markers on the trail"></td>
  </tr>
</table>

## The replay

<p align="center">
  <img src="docs/media/replay.jpg" alt="The replay: incident list on the left, the arm and fixture in 3D, an incident card on the right and a timeline with markers along the bottom" width="100%">
</p>

- Incident list on the left, each with its time and a one-line title. **How it decides** opens the rules with the actual thresholds.
- The arm in the middle. Hover a joint in the side panel and it lights up on the model. The trail is the gripper's path; the bright part is where it has already been.
- The card on the right: what happened, when, for how long. **Copy link** gives a URL that opens at that exact moment. **Report** copies a short markdown write-up.
- The timeline at the bottom has a faint speed trace and an orange tick for each incident. Space plays and pauses, arrow keys step, `j`/`k` jump between incidents, `f` follows the gripper.

<table>
  <tr>
    <td width="50%"><img src="docs/media/replay-aloha.jpg" alt="Two ViperX arms from the ALOHA simulation passing a cube"></td>
    <td width="50%"><img src="docs/media/replay-so101.jpg" alt="A real SO-101 recording: putting a Lego brick in a box"></td>
  </tr>
</table>

On a phone the scene sits on top and the panels move into a sheet underneath.

<p align="center">
  <img src="docs/media/mobile-hero.jpg" alt="Landing page on a phone" width="24%">
  <img src="docs/media/mobile-found-1.jpg" alt="An incident card on a phone" width="24%">
  <img src="docs/media/mobile-replay.jpg" alt="The replay on a phone" width="24%">
</p>

## What it looks for

The rules are deliberately simple, so you can check them yourself. All thresholds live in one object, `THRESHOLDS` in [`src/lib/rules.ts`](src/lib/rules.ts).

| Rule | Fires when |
|---|---|
| Joint at its limit | A joint comes within 2° of the end of its travel and stays there for 0.15 s or more. Grippers are skipped (they hit their stops on purpose), and so is an arm parked at rest at the start or end. |
| Speed spike | An arm joint turns faster than 4.5 rad/s (about 258°/s). |
| Sudden stop | The gripper is moving faster than 0.18 m/s and drops below 0.03 m/s within 0.1 s, braking harder than 4 m/s². |
| Near collision | The gripper or wrist comes within 3 cm of something in the scene that isn't the object being picked. |
| Gripper fired early | The gripper starts closing while the object is more than 3 cm away. When the object isn't tracked, it uses arm speed instead: closing while still moving faster than 0.12 m/s. |
| Fell behind its command | A joint sits more than 17° away from where it was told to go for 0.4 s or more. Needs a command topic in the file. |

Gripper positions come from forward kinematics on the URDF, done in a small DOM-free solver ([`src/lib/kin.ts`](src/lib/kin.ts)) so it can run inside the worker.

### Testing the rules

The staged recording exists so the rules can be checked against a known answer. [`src/lib/sim/staged.ts`](src/lib/sim/staged.ts) scripts an SO-101 doing a pick-and-place with four failures planted at known times: the gripper closes early at 3.0 s, brushes a fixture at about 6.9 s, pins the wrist at 9.8 s and stops dead at 12.0 s. The tests check that each one is found within 0.35 s of where it was planted and that nothing else is flagged. They also check that a smooth stop, a parked arm and normal gripper use don't trip anything, run the ALOHA sample through the rules, and round-trip the staged run through MCAP.

```bash
npx -y pnpm@10.30.2 test
```

## Formats

| Format | What it reads |
|---|---|
| **MCAP** (`.mcap`) | `sensor_msgs/JointState` on any topic, as ROS 2 CDR or JSON. Chunks compressed with zstd or lz4 are fine. If there's a `robot_description` it uses that URDF; a `/scene` topic with boxes and a `/target` topic are optional. A topic named like `cmd` or `command` is read as the commanded positions. |
| **LeRobot** (`.parquet`) | `observation.state` and `action` columns from a LeRobot v2/v3 dataset. Pick the episode from the top bar. ALOHA and SO-101 joint layouts are recognised and mapped onto their URDFs. |

Drag a file anywhere onto the replay page, or use **Open file**.

## Running it locally

```bash
npx -y pnpm@10.30.2 install
```

```bash
npx -y pnpm@10.30.2 dev
```

Then open http://localhost:3003. No API keys, no `.env`.

To rebuild the staged recording after changing the script:

```bash
npx -y pnpm@10.30.2 staged
```

## How it's put together

- **Loading.** [`src/workers/load.worker.ts`](src/workers/load.worker.ts) fetches or reads the file, parses it ([`parse-mcap.ts`](src/lib/parse-mcap.ts), [`parse-lerobot.ts`](src/lib/parse-lerobot.ts)), runs forward kinematics and the rules, and hands typed arrays back to the page. The preloader on the landing page is driven by that real progress plus the mesh and font loads.
- **State.** A small zustand store holds the current time, playback speed, the selected incident and the camera shot.
- **3D.** react-three-fiber with `urdf-loader`. Meshes were decimated to around 2,000 triangles each with meshoptimizer so the whole arm loads in a few hundred KB. Robot frames are Z-up; the scene is Y-up.
- **Motion.** Lenis for scrolling, GSAP ScrollTrigger for the pinned beats. Each beat writes into one shared object (time, camera, trail), and the scene reads from it every frame, so the 3D never fights the scroll.

## Data

All bundled data is small, public and openly licensed. Nothing is fetched from a third party at runtime.

| What | Source | Licence |
|---|---|---|
| ALOHA cube transfer, 23 episodes | [lerobot/aloha_sim_transfer_cube_human](https://huggingface.co/datasets/lerobot/aloha_sim_transfer_cube_human) | MIT |
| SO-101 pick and place, 50 episodes | [lerobot/svla_so101_pickplace](https://huggingface.co/datasets/lerobot/svla_so101_pickplace) | Apache-2.0 |
| SO-101 model | [TheRobotStudio/SO-ARM100](https://github.com/TheRobotStudio/SO-ARM100) | Apache-2.0 |
| ViperX 300s (ALOHA) model | [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) | BSD-3-Clause |
| Staged failures | Generated here, see `scripts/make-staged.mts` | Same as this repo |

Only the joint-state columns were kept from the LeRobot datasets; the camera video wasn't bundled. Licence files sit next to each robot model in `public/robots/`.

## Stack

Next.js 15, React 19, Tailwind 4, three.js with react-three-fiber and drei, urdf-loader, @mcap/core, hyparquet, zustand, GSAP with ScrollTrigger, Lenis, Vitest.

---

Built by Manas Dhanawat. It pairs with AegisTrace: both are about working out why an autonomous system did what it did.
