import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: "/",
    name: "ChoreQuest — Family Habits, Chores & Rewards",
    short_name: "ChoreQuest",
    description:
      "Gamify daily habits and household chores with gleaming credits, a 3D piggy bank & vault, and mobile alerts.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#060914",
    theme_color: "#060914",
    orientation: "portrait",
    icons: [
      {
        src: "/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
