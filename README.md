<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/media/logo-dark.svg">
    <img src="docs/media/logo-light.svg" alt="" width="52">
  </picture>
</p>

<h1 align="center">Black Box</h1>

<p align="center">
  A flight recorder for robot arms. Open a recording, watch it in 3D, and see the exact second it went wrong.<br>
  Then scan a whole dataset before you train on it, or plan a motion and check it before it reaches the arm.
</p>

<p align="center">
  <a href="https://blackbox.manasworks.space"><b>Live site</b></a> ·
  <a href="#the-replay">Replay</a> ·
  <a href="#dataset-scan">Dataset scan</a> ·
  <a href="#motion-lab">Motion lab</a> ·
  <a href="#the-six-rules">The rules</a> ·
  <a href="#run-it-locally">Run it</a>
</p>

<p align="center">
  <img alt="Next.js 15" src="https://img.shields.io/badge/Next.js-15-151619?style=flat-square">
  <img alt="three.js" src="https://img.shields.io/badge/three.js-react--three--fiber-151619?style=flat-square">
  <img alt="Reads MCAP and LeRobot" src="https://img.shields.io/badge/reads-MCAP_·_LeRobot-151619?style=flat-square">
  <img alt="20 tests" src="https://img.shields.io/badge/tests-20_passing-3157ff?style=flat-square">
  <img alt="No uploads" src="https://img.shields.io/badge/uploads-none-3157ff?style=flat-square">
</p>

<p align="center">
  <img src="docs/media/hero.jpg" alt="The landing page: an SO-101 arm in 3D beside the headline 'Find the second your robot froze.' and a live readout of the recording" width="100%">
</p>

When a robot arm does something odd, what you have afterwards is usually a log: thousands of rows of joint angles, fifty a second. The answer is in there, but nobody reads it row by row.

Black Box rebuilds the run in 3D from that log, using the robot's own model (its URDF), and checks every frame against six rules you can read in a minute. Each hit becomes a marker on the timeline with a sentence that says what happened and the numbers behind it.

Everything runs in the browser. Files are parsed in a Web Worker and never uploaded. There's no account, no API key and no backend.

## What's in it

| | What it's for | Where |
|---|---|---|
| **Replay** | One recording, when something broke. 3D playback, incident list, tunable rules, joint plots, links to a moment. | [`/replay`](https://blackbox.manasworks.space/replay) |
| **Dataset scan** | A whole LeRobot dataset, before training. Every episode through the rules, split into clean and flagged, with an export for your training script. | [`/scan`](https://blackbox.manasworks.space/scan) |
| **Motion lab** | A motion you're planning for an SO-101. Set poses with sliders, add a fixture or an e-stop, and watch the rules react as you drag. | [`/lab`](https://blackbox.manasworks.space/lab) |

All three share the rule code in [`src/lib/rules.ts`](src/lib/rules.ts), so a flag means the same thing in each.

## The replay

<p align="center">
  <img src="docs/media/replay.jpg" alt="The replay: four incidents listed on the left, the arm passing a fixture in 3D with incident rings, the selected incident explained on the right, and a timeline with incident ticks along the bottom" width="100%">
</p>

- **Incidents** on the left, each with its time and a one-line title. Click one and the camera flies to it, rewinds 0.8 s and plays the moment at quarter speed.
- **The card** on the right says what happened, when, and for how long. **Copy link** gives a URL that opens at that incident (for example `/replay?sample=staged&at=1`). **Report** copies a short markdown write-up.
- **Tune rules** turns each rule on or off and moves its threshold with a slider. The incident list updates as you drag. **CSV** downloads the incidents.
- **Joints** shows the current angle of every joint against its limits; hover one and that link lights up on the model. **Plots** draws a small chart per joint with its limit bands and the flagged spans shaded, and clicking a chart seeks there.
- **The timeline** has a faint speed trace and a blue tick per incident. Space plays and pauses, the arrow keys step a frame (Shift steps a second), `j` and `k` jump between incidents, `f` resets the camera and Esc closes the card. **Follow** keeps the camera on the gripper.

It opens on one of three bundled recordings, or drag your own `.mcap` or `.parquet` anywhere on the page.

<table>
  <tr>
    <td width="50%"><img src="docs/media/replay-aloha.jpg" alt="Two ViperX arms from the ALOHA simulation passing a cube"></td>
    <td width="50%"><img src="docs/media/replay-so101.jpg" alt="A real SO-101 recording: putting a Lego brick in a box"></td>
  </tr>
</table>

## Dataset scan

<p align="center">
  <img src="docs/media/scan.jpg" alt="The dataset scan on the ALOHA set: 23 episodes, 20 clean, 3 flagged, a count per rule, the training snippet, and the episode table" width="100%">
</p>

A policy learns from a bad demonstration as readily as from a good one. The scan runs every episode of a LeRobot dataset through the rules in a worker and shows:

- episode, clean, flagged and incident counts, and a bar per rule;
- a table of episodes with each incident placed on a small timeline, filtered to all, flagged or clean, and sortable by incident count;
- **Download JSON** with the clean episode list and each flagged episode's incidents, and a **CSV** with one row per episode.

The clean list drops straight into LeRobot:

```python
clean = json.load(open("aloha_sim_transfer_cube_human-scan.json"))["clean"]
ds = LeRobotDataset(repo_id, episodes=clean)
```

Click an episode to open it in the replay. If you've tuned the rules in the replay, the scan uses your thresholds. On the bundled data it flags 3 of the 23 ALOHA episodes and 16 of the 50 SO-101 episodes, most of the SO-101 ones a joint falling behind its command.

## Motion lab

<p align="center">
  <img src="docs/media/lab.jpg" alt="The motion lab: pose list and joint sliders on the left, the SO-101 next to a fixture post with incident rings in the middle, three near-collision warnings and the scene controls on the right" width="100%">
</p>

Plan an SO-101 motion as a list of poses. Each pose has six joint sliders, bounded by the URDF's limits, and the time the move into it takes. Moves between poses follow a minimum-jerk curve sampled at 50 Hz, and the rules run again on every change.

- Four starting points: a clean pick and place, a rushed carry that trips the speed check, a post in the way that trips the clearance check, and an e-stop partway through a fast sweep.
- A fixture post you can move and resize, and an e-stop you can place anywhere on the timeline.
- **Download .mcap** writes the motion as a ROS 2 style MCAP in the browser. **Open in replay** hands it to the replay directly.

A pass here means the plan is clean. A real arm lags a little behind its plan, so it doesn't promise a clean run on the hardware.

## The landing page

The front page tells one recording as a story, with the 3D arm fixed behind the text. Before you scroll, the arm rehearses the start of its pick, the camera leans toward your pointer, and a small readout in the corner shows the playhead and two joints. The last word of the headline keeps changing to another way the run can go wrong.

<p align="center">
  <img src="docs/media/preloader.jpg" alt="The preloader: the logo's two-link arm homing into its rest pose above a calibration scale" width="100%">
</p>

The preloader is the arm homing: it unfolds into its rest pose exactly as far as the recording, the meshes and the fonts have loaded. Then the scroll takes over the playhead, and the recording's own timeline sits along the bottom of the screen.

1. **The run.** The staged SO-101 session plays out as you scroll and freezes mid-swing at 12 s. The raw `/joint_states` rows tick by in the corner.
2. **Rewind.** Scrolling on plays it backwards.
3. **What it found.** One stop per incident, each with its own camera shot, read off a scale of the run.
4. **The rules, the tools, and what stays on your machine.**

<table>
  <tr>
    <td width="50%"><img src="docs/media/fail.jpg" alt="The run: 'Twelve seconds in, it froze mid-swing.' with raw joint rows below"></td>
    <td width="50%"><img src="docs/media/rewind.jpg" alt="Rewind: the run playing backwards with a timecode"></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/media/found-2.jpg" alt="An incident read off the scale: 00:06.86, near collision, 'Gripper brushed past the fixture'"></td>
    <td width="50%"><img src="docs/media/tools.jpg" alt="The tools section: Replay, Dataset scan and Motion lab"></td>
  </tr>
</table>

On a phone the scene sits on top and the panels move into a sheet underneath.

<p align="center">
  <img src="docs/media/mobile-hero.jpg" alt="Landing page on a phone" width="24%">
  <img src="docs/media/mobile-found-1.jpg" alt="An incident on a phone" width="24%">
  <img src="docs/media/mobile-replay.jpg" alt="The replay on a phone" width="24%">
</p>

## The six rules

There's no model. Each rule is a threshold on the recording, and every default lives in one object, `THRESHOLDS` in [`src/lib/rules.ts`](src/lib/rules.ts). All of them can be changed from **Tune rules** in the replay.

| Rule | Fires when |
|---|---|
| Joint at its limit | A joint comes within 2° of the end of its travel and stays there for 0.15 s or more. Grippers are skipped (they hit their stops on purpose), and so is an arm parked at rest at the start or end. |
| Speed spike | An arm joint turns faster than 4.5 rad/s (about 258°/s). |
| Sudden stop | The gripper is moving faster than 0.18 m/s and drops below 0.03 m/s within 0.1 s, braking harder than 4 m/s². |
| Near collision | The gripper or wrist comes within 3 cm of something in the scene that isn't the object being picked. |
| Gripper fired early | The gripper starts closing while the object is more than 3 cm away. When the object isn't tracked, it uses arm speed instead: closing while still moving faster than 0.12 m/s. |
| Fell behind its command | A joint sits more than 17° from where it was told to be for 0.4 s or more. Needs a command topic or an `action` column. |

Gripper and wrist positions come from forward kinematics on the URDF, in a small solver with no DOM dependency ([`src/lib/kin.ts`](src/lib/kin.ts)) so it runs inside the worker.

### How the rules are tested

[`src/lib/sim/staged.ts`](src/lib/sim/staged.ts) scripts an SO-101 pick and place with four failures planted at known times: the gripper closes early at 3.0 s, brushes a fixture at about 6.9 s, pins the wrist at 9.8 s and stops dead at 12.0 s. The tests check that each is found within 0.35 s of where it was planted and that nothing else is flagged. They also check that a smooth stop, a parked arm and normal gripper use stay quiet, run the ALOHA sample through the rules, check that each motion lab preset trips exactly the rule it's meant to, and round-trip recordings through MCAP.

```bash
npx -y pnpm@10.30.2 test
```

## Formats

| Format | What it reads |
|---|---|
| **MCAP** (`.mcap`) | `sensor_msgs/JointState` on any topic, as ROS 2 CDR or JSON, in zstd or lz4 chunks. A `robot_description` topic supplies the URDF. A `/scene` topic with boxes and a `/target` topic are optional. A second joint topic named like `cmd` or `command` is read as the commanded positions. |
| **LeRobot** (`.parquet`) | `observation.state` and `action` columns from a LeRobot v2/v3 dataset. ALOHA and SO-100/101 joint layouts are recognised and mapped onto their URDFs. Pick the episode from the top bar. |

An arm the app doesn't know is drawn from its URDF if the file carries one, or you can drop the `.urdf` in alongside the recording.

## Run it locally

```bash
npx -y pnpm@10.30.2 install
```

```bash
npx -y pnpm@10.30.2 dev
```

Then open http://localhost:3003. There are no API keys and no `.env` file.

To rebuild the staged recording after changing its script:

```bash
npx -y pnpm@10.30.2 staged
```

## How it's put together

- **Loading.** [`load.worker.ts`](src/workers/load.worker.ts) reads the file, parses it ([`parse-mcap.ts`](src/lib/parse-mcap.ts), [`parse-lerobot.ts`](src/lib/parse-lerobot.ts)), runs forward kinematics and the rules, and transfers typed arrays back. [`scan.worker.ts`](src/workers/scan.worker.ts) does the same for every episode in a dataset.
- **Rules.** `detect()` takes the thresholds and the set of enabled rules as arguments, so retuning re-runs only the checks, not the parsing or the kinematics.
- **Planning.** [`sim/plan.ts`](src/lib/sim/plan.ts) turns the lab's poses into a recording, and [`sim/export.ts`](src/lib/sim/export.ts) writes it as MCAP with `@mcap/core`.
- **State.** A zustand store holds the playhead, speed, selection, camera shot and rule settings.
- **3D.** react-three-fiber with `urdf-loader`. Meshes were decimated with meshoptimizer to about 2,000 triangles each, so the SO-101 model and its meshes come to about 1.4 MB. Robot frames are Z-up; the scene is Y-up.
- **Motion.** Lenis for scrolling and GSAP ScrollTrigger for the pinned sections. Each section writes the playhead and camera into one shared object that the scene reads and eases toward every frame, so the 3D never fights the scroll. Motion is cut back under `prefers-reduced-motion`.

## Data

All bundled data is small, public and openly licensed. Nothing is fetched from a third party at runtime.

| What | Source | Licence |
|---|---|---|
| ALOHA cube transfer, 23 episodes | [lerobot/aloha_sim_transfer_cube_human](https://huggingface.co/datasets/lerobot/aloha_sim_transfer_cube_human) | MIT |
| SO-101 pick and place, 50 episodes | [lerobot/svla_so101_pickplace](https://huggingface.co/datasets/lerobot/svla_so101_pickplace) | Apache-2.0 |
| SO-101 model | [TheRobotStudio/SO-ARM100](https://github.com/TheRobotStudio/SO-ARM100) | Apache-2.0 |
| ViperX 300 S (ALOHA) model | [MuJoCo Menagerie](https://github.com/google-deepmind/mujoco_menagerie) | BSD-3-Clause |
| Staged failures | Generated here by `scripts/make-staged.mts` | Same as this repo |

Only the joint-state columns were kept from the LeRobot datasets; the camera video isn't bundled. Licence files sit next to each robot model in `public/robots/`.

## Not built yet

The landing page lists a Pro tier as coming later. None of it exists in this repo. It's the work that needs a server or a live connection:

- training a policy on a scan's clean episodes;
- physics replay in MuJoCo, to see contact forces;
- a live ROS 2 bridge that flags a running robot;
- camera video synced to the 3D replay;
- rules written in Python or TypeScript;
- a CI check that fails a pull request when a new policy trips more rules;
- a team workspace, and streaming for hours-long logs.

<p align="center">
  <img src="docs/media/pro.jpg" alt="The 'coming later' section of the landing page" width="100%">
</p>

## Stack

Next.js 15, React 19, Tailwind 4, three.js with react-three-fiber and drei, urdf-loader, @mcap/core, hyparquet, zustand, GSAP with ScrollTrigger, Lenis, Vitest.

---

Built by Manas Dhanawat. It pairs with AegisTrace, which does the same job for AI agents: working out why an autonomous system did what it did.
