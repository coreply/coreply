import { TextClassContext } from "@/components/ui/text";
import { cn } from "@/lib/utils";
import * as DropdownMenuPrimitive from "@rn-primitives/dropdown-menu";
import * as React from "react";
import { Platform, StyleSheet } from "react-native";

const DropdownMenu = DropdownMenuPrimitive.Root;
const useDropdownMenuContext = DropdownMenuPrimitive.useRootContext;

const DropdownMenuTrigger = DropdownMenuPrimitive.Trigger;

const DropdownMenuGroup = DropdownMenuPrimitive.Group;

function DropdownMenuContent({
  className,
  portalHost,
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Content> & {
  portalHost?: string;
}) {
  const content = (
    <DropdownMenuPrimitive.Content
      sideOffset={sideOffset}
      className={cn(
        "bg-popover border-border z-50 min-w-[8rem] overflow-hidden rounded-md border p-1 shadow-md shadow-black/5",
        Platform.select({
          web: cn(
            "animate-in fade-in-0 zoom-in-95",
            props.side === "bottom" && "slide-in-from-top-2",
            props.side === "top" && "slide-in-from-bottom-2",
          ),
        }),
        className,
      )}
      {...props}
    />
  );

  // Radix slots the web portal onto a single child, even when an overlay is hidden.
  return (
    <DropdownMenuPrimitive.Portal hostName={portalHost}>
      {Platform.OS === "web" ? content : (
        <>
          <DropdownMenuPrimitive.Overlay style={StyleSheet.absoluteFill} />
          {content}
        </>
      )}
    </DropdownMenuPrimitive.Portal>
  );
}

function DropdownMenuItem({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Item> & {
  variant?: "default" | "destructive";
}) {
  return (
    <TextClassContext.Provider
      value={cn(
        "text-sm font-sans",
        variant === "destructive" ? "text-destructive" : "text-foreground",
      )}
    >
      <DropdownMenuPrimitive.Item
        className={cn(
          "active:bg-accent group relative flex w-full flex-row items-center gap-2 rounded-sm px-2 py-2 sm:py-1.5",
          Platform.select({
            web: "focus:bg-accent focus:text-accent-foreground cursor-default outline-none",
          }),
          variant === "destructive" &&
            Platform.select({
              web: "focus:bg-destructive/10 focus:text-destructive",
            }),
          props.disabled && "opacity-50",
          className,
        )}
        {...props}
      />
    </TextClassContext.Provider>
  );
}

function DropdownMenuLabel({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Label>) {
  return (
    <DropdownMenuPrimitive.Label
      className={cn("text-muted-foreground px-2 py-2 text-xs sm:py-1.5", className)}
      {...props}
    />
  );
}

function DropdownMenuSeparator({
  className,
  ...props
}: React.ComponentProps<typeof DropdownMenuPrimitive.Separator>) {
  return (
    <DropdownMenuPrimitive.Separator
      className={cn("bg-border -mx-1 my-1 h-px", className)}
      {...props}
    />
  );
}

export {
  DropdownMenu,
  DropdownMenuTrigger,
  useDropdownMenuContext,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuGroup,
};
