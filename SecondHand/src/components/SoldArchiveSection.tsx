import { soldArchive } from '../data/soldArchive';

export default function SoldArchiveSection() {
  return (
    <section aria-labelledby="sold-archive-heading" className="border-t border-luxury-border py-12 md:py-16">
      <div className="mb-7 flex flex-wrap items-end justify-between gap-3 border-b border-luxury-border pb-5">
        <div>
          <p className="text-xs uppercase tracking-[.18em] text-luxury-gray">A little history</p>
          <h2 id="sold-archive-heading" className="mt-2 font-serif text-3xl">Previously Sold</h2>
        </div>
        <p className="text-xs uppercase tracking-wider text-luxury-gray">{soldArchive.length} pieces · community favourites</p>
      </div>
      <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-6 sm:gap-y-8 md:grid-cols-3 xl:grid-cols-4">
        {soldArchive.map((piece) => (
          <article key={piece.image} className="group min-w-0">
            <div className="relative aspect-[3/4] overflow-hidden bg-[#eee8df]">
              <img
                src={piece.image}
                alt={piece.title}
                loading="lazy"
                decoding="async"
                className="h-full w-full object-cover opacity-90 grayscale-[20%] transition duration-500 group-hover:scale-[1.03] group-hover:opacity-100 group-hover:grayscale-0"
              />
              <span className="absolute left-2 top-2 bg-luxury-charcoal/90 px-2.5 py-1.5 text-[9px] font-semibold uppercase tracking-[.16em] text-white sm:left-3 sm:top-3">
                Sold out
              </span>
            </div>
            <h3 className="mt-3 line-clamp-2 break-words font-serif text-base sm:text-lg">{piece.title}</h3>
            <p className="mt-1 truncate text-xs text-luxury-gray">Sold by {piece.sellerName}</p>
          </article>
        ))}
      </div>
    </section>
  );
}
