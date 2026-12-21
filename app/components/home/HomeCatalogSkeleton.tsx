// Server component — the <Suspense> fallback of the home page's catalog part
// (HomeCatalog) while the product data streams in. It is the same section as
// HomeCategories — the same id, scroll margin and padding at every width — so
// the page does not jump when the categories swap in, and an anchor jump to
// /#products made during loading does not land under the menu bar.
import { CONTENT_WIDTH } from "./homeStyles";

const PLACEHOLDER = "animate-pulse bg-[var(--brand-tint-strong)]";

export default function HomeCatalogSkeleton() {
  return (
    <section
      id="products"
      aria-busy="true"
      aria-label="กำลังโหลดสินค้า"
      className="scroll-mt-20 md:scroll-mt-24 py-14 min-[760px]:py-24 bg-white"
    >
      <div className={CONTENT_WIDTH}>
        <div className="flex flex-col gap-6 min-[1000px]:flex-row min-[1000px]:items-start min-[1000px]:justify-between">
          <div>
            <div className={`h-9 w-64 max-w-full rounded-lg min-[760px]:h-12 ${PLACEHOLDER}`} />
            <div className={`mt-3 h-6 w-80 max-w-full rounded ${PLACEHOLDER}`} />
          </div>
          <div className={`h-14 w-full max-w-[560px] rounded-full min-[1000px]:w-[480px] ${PLACEHOLDER}`} />
        </div>

        <div className="mt-8 grid auto-rows-fr grid-cols-1 gap-px overflow-hidden rounded-[14px] border border-[var(--brand-line)] bg-[var(--brand-line)] min-[760px]:mt-12 min-[760px]:grid-cols-2 min-[900px]:grid-cols-3 min-[1160px]:grid-cols-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3.5 bg-white px-4 py-3 min-[760px]:py-5 min-[760px]:pr-3.5 min-[760px]:pl-[18px]">
              <div className={`h-[60px] w-[60px] shrink-0 rounded-lg min-[760px]:h-[84px] min-[760px]:w-[84px] ${PLACEHOLDER}`} />
              <div className={`h-5 w-3/5 rounded ${PLACEHOLDER}`} style={{ animationDelay: `${i * 100}ms` }} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
