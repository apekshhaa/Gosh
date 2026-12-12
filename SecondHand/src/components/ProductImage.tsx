import { useState } from 'react';
import type { ImgHTMLAttributes } from 'react';

type ProductImageProps = {
  src?: string | null;
  alt: string;
  className?: string;
  loading?: 'eager' | 'lazy';
  referrerPolicy?: ImgHTMLAttributes<HTMLImageElement>['referrerPolicy'];
  onClick?: () => void;
};

/** Keeps product imagery visible when available and gives missing/broken photos a clear, sized fallback. */
export default function ProductImage({ src, alt, className = '', loading = 'lazy', referrerPolicy, onClick }: ProductImageProps) {
  const [failedSource, setFailedSource] = useState<string>();
  const available = Boolean(src) && failedSource !== src;

  if (!available) {
    return <span role="img" aria-label={`${alt} photo unavailable`} onClick={onClick} className={`flex h-full w-full items-center justify-center bg-[#eee8df] px-3 text-center font-serif text-xl text-luxury-gray ${className}`}>GOSH<span className="sr-only"> · Photo unavailable</span></span>;
  }

  return <img src={src!} alt={alt} loading={loading} referrerPolicy={referrerPolicy} onClick={onClick} onError={() => setFailedSource(src!)} className={className} />;
}
