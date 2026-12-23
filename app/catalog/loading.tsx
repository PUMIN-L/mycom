// Skeleton shown while the catalog loads. Renders INSIDE catalog/layout.tsx
// (Navbar + main + Footer stay mounted), and mirrors CatalogClient's real
// layout — the same max-w-5xl column, a breadcrumb bar and a LEFT-aligned title
// and intro, then the same wrapping, centred list of portrait (4/5) cards with
// their two text bars and two button bars — so there is no reflow when the
// documents resolve.
export default function Loading() {
  return (
    <div className="section-wrapper">
      <div className="mx-auto max-w-5xl pt-8">
        <div className="mb-8 h-5 w-48 max-w-full rounded bg-gray-200/50 animate-pulse" />
        <div className="mb-10 max-w-4xl">
          <div className="mb-4 h-10 w-72 max-w-full rounded-lg bg-gray-200/70 animate-pulse md:h-14" />
          <div className="h-5 w-full max-w-xl rounded bg-gray-200/50 animate-pulse" />
        </div>
        <ul className="flex flex-wrap justify-center gap-8">
          {Array.from({ length: 3 }).map((_, i) => (
            <li
              key={i}
              className="flex w-full flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm sm:w-[calc((100%-2rem)/2)] lg:w-[calc((100%-4rem)/3)]"
            >
              <div className="aspect-[4/5] bg-gray-100 animate-pulse" />
              <div className="p-5">
                <div className="h-5 w-3/4 rounded bg-gray-200/60 animate-pulse" />
                <div className="mt-2 h-4 w-1/2 rounded bg-gray-200/40 animate-pulse" />
                <div className="mt-4 flex gap-3">
                  <div className="h-11 flex-1 rounded-[10px] bg-gray-200/60 animate-pulse" />
                  <div className="h-11 flex-1 rounded-[10px] bg-gray-200/40 animate-pulse" />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
