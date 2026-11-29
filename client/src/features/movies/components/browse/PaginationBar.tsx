import { Pager } from '../../../../components/ui/index.js';
import type { Pagination } from '../../../../store/browseStore.js';

interface PaginationBarProps {
  pagination: Pagination;
  onChange: (page: number) => void;
}

/** Result count + kit Pager. */
export const PaginationBar = ({ pagination, onChange }: PaginationBarProps) => {
  const { page, totalPages, total } = pagination;
  if (totalPages <= 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
      <span className="text-xs text-muted">{total} results</span>
      <Pager page={page} totalPages={totalPages} onChange={onChange} />
    </div>
  );
};
