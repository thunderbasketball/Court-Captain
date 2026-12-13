import type { MetadataRoute } from "next";

// The app on a phone's home screen (Earl, Dec 13: run it like an app): its name and icon, opened full screen (no browser
// bars) at the start page, which takes each person to their own Home once logged in.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "CourtCaptain",
    short_name: "CourtCaptain",
    description: "Teams, games, practices, rosters and leagues",
    start_url: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
