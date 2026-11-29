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
    const name = table?.querySelector<HTMLTableCellElement>("th.collection-records-table-identity");
    if (!amount || !table || !viewport || !name) return;
    const actions = hasPinnedActions ? table.querySelector<HTMLTableCellElement>("th.collection-records-table-actions") : null;
    let firstVisible = 0;
    let lastVisible = Infinity;
    const update = () => {
      const left = viewport.scrollLeft;
      table.toggleAttribute("data-amount-pinned", left < firstVisible || left > lastVisible);
    };
    const measure = () => {
      // scrollLeft is in layout pixels even while the View All dialog scales in.
      // Both headings share an offset parent; the sticky name already includes the scroll displacement.
      const pinnedActionsWidth = actions && getComputedStyle(actions).right !== "auto" ? actions.offsetWidth : 0;
      const visibleRight = viewport.clientWidth - pinnedActionsWidth;
      const visibleLeft = name.offsetLeft + name.offsetWidth - viewport.scrollLeft;
      firstVisible = amount.offsetLeft + amount.offsetWidth - visibleRight - 1;
      lastVisible = amount.offsetLeft - visibleLeft + 1;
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
