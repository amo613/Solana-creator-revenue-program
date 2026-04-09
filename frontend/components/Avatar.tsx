import Image from "next/image";

interface AvatarProps {
  src: string | null | undefined;
  alt: string;
  size: number;
  className?: string;
  fallback?: string;
}

export default function Avatar({ src, alt, size, className = "", fallback }: AvatarProps) {
  if (!src) {
    return (
      <div
        className={`flex items-center justify-center text-white font-black ${className}`}
        style={{ width: size, height: size }}
      >
        {fallback ?? alt?.[0]?.toUpperCase() ?? "?"}
      </div>
    );
  }

  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      className={`object-cover ${className}`}
      unoptimized
    />
  );
}
