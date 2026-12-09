"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Right-hand slide-over (Radix Dialog for a11y + Framer Motion spring).
 * Controlled: pass `open` / `onOpenChange`.
 */
export function Drawer({
  open,
  onOpenChange,
  title,
  children,
  className,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  const reduce = useReducedMotion();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <AnimatePresence>
        {open && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild forceMount>
              <motion.div
                className="fixed inset-0 z-[60] bg-ink/50"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.2 }}
              />
            </Dialog.Overlay>
            <Dialog.Content asChild forceMount aria-describedby={undefined}>
              <motion.aside
                className={cn("fixed inset-y-0 right-0 z-[60] flex w-full max-w-lg flex-col border-l border-hairline bg-white", className)}
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 38, mass: 0.9 }}
              >
                <header className="flex items-center justify-between border-b border-hairline px-5 py-4">
                  <Dialog.Title className="text-base font-semibold">{title}</Dialog.Title>
                  <Dialog.Close aria-label="Close" className="grid size-9 place-items-center transition-colors hover:bg-surface">
                    <X className="size-5" />
                  </Dialog.Close>
                </header>
                <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>
              </motion.aside>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}
