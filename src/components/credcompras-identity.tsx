import Image from "next/image";

export function CredComprasIdentity() {
  return <span className="credcompras-identity">
    <Image src="/brand/credcompras-192.png" alt="" className="credcompras-mark" width={30} height={30} />
    <span>CredCompras</span>
  </span>;
}
