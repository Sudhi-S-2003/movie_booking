import { BrandMark } from './BrandMark.js';

interface SidebarBrandProps {
  /** Console name shown under the brand, e.g. "Admin console". */
  subtitle?: string;
}

/** Sidebar header: the portal's brand (from its theme) and the console name. */
export const SidebarBrand: React.FC<SidebarBrandProps> = ({ subtitle }) => (
  <div className="mb-6 px-2 pr-10 lg:pr-2">
    <BrandMark {...(subtitle ? { subtitle } : {})} />
  </div>
);
