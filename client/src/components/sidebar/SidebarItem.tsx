import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { NavLink } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ExternalLink } from 'lucide-react';

interface SidebarItemProps {
  icon: React.ElementType;
  label: string;
  to: string;
  colorClass?: string;
  pillId?: string;
}

export const SidebarItem: React.FC<SidebarItemProps> = ({ icon: Icon, label, to, pillId = 'sidebar-active-pill' }) => {
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY });
  };

  const closeContextMenu = () => setContextMenu(null);

  useEffect(() => {
    if (!contextMenu) return;

    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        closeContextMenu();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeContextMenu();
    };

    // Need timeout so the click that opens the menu doesn't immediately close it
    setTimeout(() => {
      window.addEventListener('click', handleClickOutside);
    }, 0);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('click', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [contextMenu]);

  const handleOpenNewTab = () => {
    // Generate full URL
    const fullUrl = window.location.origin + to;
    window.open(fullUrl, '_blank', 'noopener,noreferrer');
    closeContextMenu();
  };

  return (
    <>
      <NavLink
        to={to}
        onContextMenu={handleContextMenu}
        className={({ isActive }) =>
          `group relative flex w-full items-center gap-3 rounded-ui px-3 py-2 text-sm transition-colors ${
            isActive ? 'bg-primary/12 font-medium text-ink' : 'text-muted hover:bg-ink/5 hover:text-ink'
          }`
        }
      >
        {({ isActive }) => (
          <>
            <Icon size={18} aria-hidden className={`shrink-0 ${isActive ? 'text-primary' : ''}`} />
            <span className="truncate">{label}</span>
            {isActive && <motion.div layoutId={pillId} className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-primary" />}
          </>
        )}
      </NavLink>

      {contextMenu &&
        createPortal(
          <div
            ref={menuRef}
            style={{ top: contextMenu.y, left: contextMenu.x }}
            className="fixed z-[100] w-48 bg-surface border border-line rounded-ui shadow-2xl py-1 overflow-hidden"
          >
            <button
              onClick={handleOpenNewTab}
              className="w-full px-4 py-2 text-left flex items-center gap-2 text-sm text-ink/80 hover:text-ink hover:bg-ink/5 transition-colors cursor-pointer"
            >
              <ExternalLink size={14} />
              Open in new tab
            </button>
          </div>,
          document.body,
        )}
    </>
  );
};
