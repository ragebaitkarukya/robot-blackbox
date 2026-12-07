// The three recordings that ship with the site.
export type Sample = {
    id: string
    name: string
    blurb: string
    kind: "mcap" | "lerobot"
    url: string
    info?: string
    tasks?: Record<number, string>
    episode?: number
    licence: string
    /** Short name used in the source line. */
    file: string
    link?: string
}

export const SAMPLES: Sample[] = [
    {
        id: "staged",
        name: "Staged failures",
        blurb: "An SO-101 arm, scripted to fail four ways. We know when, so you can check the rules.",
        kind: "mcap",
        url: "/samples/staged-so101.mcap",
        licence: "Made for this project",
        file: "staged-so101",
    },
    {
        id: "aloha",
        name: "ALOHA cube hand-off",
        blurb: "Two ViperX arms in simulation, driven by a person. 23 episodes of passing a cube.",
        kind: "lerobot",
        url: "/samples/aloha_sim_transfer_cube_human/data.parquet",
        info: "/samples/aloha_sim_transfer_cube_human/info.json",
        tasks: { 0: "Pick up the cube with the right arm and pass it to the left arm." },
        episode: 22,
        licence: "MIT",
        file: "aloha_sim_transfer_cube_human",
        link: "https://huggingface.co/datasets/lerobot/aloha_sim_transfer_cube_human",
    },
    {
        id: "so101",
        name: "SO-101 pick and place",
        blurb: "A real SO-101 on a desk, teleoperated. 50 episodes of putting a Lego brick in a box.",
        kind: "lerobot",
        url: "/samples/svla_so101_pickplace/data.parquet",
        info: "/samples/svla_so101_pickplace/info.json",
        tasks: { 0: "Put the pink Lego brick into the transparent box." },
        episode: 42,
        licence: "Apache-2.0",
        file: "svla_so101_pickplace",
        link: "https://huggingface.co/datasets/lerobot/svla_so101_pickplace",
    },
]
