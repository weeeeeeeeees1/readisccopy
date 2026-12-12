import type { CSSProperties } from "react";

export default function Avatar({
  handle,
  url,
  size = 24,
}: {
  handle: string;
  url?: string;
  size?: number;
}) {
  const style = { width: size, height: size } as CSSProperties;
  if (url) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="avatar-img" style={style} src={url} alt={handle} />;
  }
  return (
    <div className="avatar-initials" style={style}>
      {handle.slice(0, 2).toUpperCase()}
    </div>
  );
}
