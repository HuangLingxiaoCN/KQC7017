import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

const sizes = [5, 10, 20];

export function usePagination<T>(items: T[], list: string) {
  const key = "labwork.pageSize." + list;
  const [size, setSize] = useState(() => {
    try {
      const saved = Number(localStorage.getItem(key));
      return sizes.includes(saved) ? saved : sizes[0];
    } catch {
      return sizes[0];
    }
  });
  const [requested, setPage] = useState(1);
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(requested, pages);
  const start = (page - 1) * size;
  // A deletion or a live refresh can remove the last page.
  useEffect(() => {
    if (requested > pages) setPage(pages);
  }, [requested, pages]);
  function resize(next: number) {
    setSize(next);
    setPage(1);
    try {
      localStorage.setItem(key, String(next));
    } catch {
      /* Storage is optional. */
    }
  }
  return {
    rows: items.slice(start, start + size),
    size,
    resize,
    page,
    pages,
    start,
    total,
    setPage,
  };
}

type Paging = ReturnType<typeof usePagination>;
export function PageSize({ paging }: { paging: Paging }) {
  return (
    <label className="page-size">
      Per page
      <select
        value={paging.size}
        onChange={(e) => paging.resize(Number(e.target.value))}
      >
        {sizes.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Pagination({ paging }: { paging: Paging }) {
  const { page, pages, total, start, size, setPage } = paging;
  if (!total) return null;
  const first = Math.max(1, Math.min(page - 2, pages - 4));
  const numbers = Array.from(
    { length: Math.min(5, pages) },
    (_, i) => first + i,
  );
  function change(button: HTMLButtonElement, next: number) {
    setPage(next);
    const top = button.closest(".panel");
    if (top && top.getBoundingClientRect().top < 0)
      top.scrollIntoView({ block: "start" });
  }
  return (
    <div className="pagination" role="group" aria-label="Pagination">
      <span aria-live="polite">
        {start + 1}–{Math.min(start + size, total)} of {total}
      </span>
      <div className="page-buttons">
        <button
          aria-label="Previous page"
          disabled={page === 1}
          onClick={(e) => change(e.currentTarget, page - 1)}
        >
          <ChevronLeft />
        </button>
        {numbers.map((n) => (
          <button
            key={n}
            aria-label={`Page ${n}`}
            aria-current={page === n ? "page" : undefined}
            onClick={(e) => change(e.currentTarget, n)}
          >
            {n}
          </button>
        ))}
        <button
          aria-label="Next page"
          disabled={page === pages}
          onClick={(e) => change(e.currentTarget, page + 1)}
        >
          <ChevronRight />
        </button>
      </div>
    </div>
  );
}
