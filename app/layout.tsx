import type { Metadata } from "next";
export const metadata: Metadata = { title: "TechbyHIT One", description: "Private team operations workspace for TechbyHIT Private Limited." };
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="en"><body>{children}</body></html>}
