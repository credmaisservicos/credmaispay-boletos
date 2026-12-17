import Image from "next/image";

/** Brand lockup: app icon plus the name as text, legible on light and dark surfaces. */
export function CredComprasIdentity({ size = "md", className = "" }: { size?: "sm" | "md" | "lg"; className?: string }) {
  const px = { sm: 24, md: 30, lg: 40 }[size];
  return <span className={`credcompras-identity is-${size}${className ? ` ${className}` : ""}`}>
    <Image src="/brand/credcompras-192.png" alt="" className="credcompras-mark" width={px} height={px} />
    <span>CredCompras</span>
  </span>;
}
