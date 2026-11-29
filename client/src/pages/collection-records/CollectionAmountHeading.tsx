import { useEffect, useRef } from "react";
import { CollectionSortHeading, type CollectionTableSort } from "./CollectionSortHeading";

export function CollectionAmountHeading({ className, hasPinnedActions = false, sort }: {
  className: string;
  hasPinnedActions?: boolean;
  sort?: CollectionTableSort | undefined;
}) {
  const ref = useRef<HTMLTableCellElement>(null);

  useEffect(() => {
    const amount = ref.current;
    const table = amount?.closest("table");
    const viewport = table?.parentElement;
    const name = table?.querySelector("th.collection-records-table-identity");
    if (!amount || !table || !viewport || !name) return;
    const actions = hasPinnedActions ? table.querySelector("th.collection-records-table-actions") : null;
    let firstVisible = 0;
    let lastVisible = Infinity;
    const update = () => {
      const left = viewport.scrollLeft;
      table.toggleAttribute("data-amount-pinned", left < firstVisible || left > lastVisible);
    };
    const measure = () => {
      const bounds = amount.getBoundingClientRect();
      const rightEdge = actions && getComputedStyle(actions).right !== "auto"
        ? actions.getBoundingClientRect().left
        : viewport.getBoundingClientRect().left + viewport.clientLeft + viewport.clientWidth;
      // Cache the horizontal interval in which the entire amount column is readable.
      firstVisible = viewport.scrollLeft + bounds.right - rightEdge - 1;
      lastVisible = viewport.scrollLeft + bounds.left - name.getBoundingClientRect().right + 1;
      const maxScroll = viewport.scrollWidth - viewport.clientWidth;
      table.toggleAttribute("data-amount-can-pin", firstVisible > 0 || maxScroll > lastVisible);
      update();
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(viewport);
    resize.observe(table);
    for (const column of table.tHead?.rows[0]?.cells ?? []) resize.observe(column);
    viewport.addEventListener("scroll", update, { passive: true });
    return () => {
      viewport.removeEventListener("scroll", update);
      resize.disconnect();
      table.removeAttribute("data-amount-can-pin");
      table.removeAttribute("data-amount-pinned");
    };
  }, [hasPinnedActions]);

  return <CollectionSortHeading cellRef={ref} field="amount" className={className} sort={sort} />;
}
