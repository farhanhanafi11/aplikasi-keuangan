import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "KeuanganKu — Pelacak Keuangan Keluarga",
    short_name: "KeuanganKu",
    description: "Aplikasi pencatatan keuangan, anggaran 3 pilar, dan aset keluarga",
    start_url: "/",
    display: "standalone",
    background_color: "#0f172a",
    theme_color: "#0f172a",
  };
}
