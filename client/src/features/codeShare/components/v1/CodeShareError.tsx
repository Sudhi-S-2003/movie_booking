import React from 'react';
import { currentPortal, portalPath } from '../../../tenancy/tenant.js';
import { ShieldAlert } from 'lucide-react';
import { Button, EmptyState } from '../../../../components/ui/index.js';

interface CodeShareErrorProps {
  message: string;
}

export const CodeShareError: React.FC<CodeShareErrorProps> = ({ message }) => {
  return (
    <div className="fixed inset-0 bg-background flex items-center justify-center p-6 z-[100]">
      <EmptyState
        className="max-w-md w-full"
        icon={<ShieldAlert className="text-rose-400" size={28} />}
        title="Something went wrong"
        description={message}
        action={
          <Button variant="secondary" onClick={() => window.location.assign(portalPath(currentPortal.code, '/'))}>
            Go to home
          </Button>
        }
      />
    </div>
  );
};
