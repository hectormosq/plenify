import { Card as MuiCard, CardContent as MuiCardContent, Typography, Box, Stack } from "@mui/material";
import { ReactNode } from "react";
import classes from "./Card.module.scss";

interface CardProps {
    title?: ReactNode;
    icon?: ReactNode;
    action?: ReactNode;
    description?: ReactNode;
    children?: ReactNode;
    className?: string;
}

export default function Card({ title, icon, action, description, children, className }: CardProps) {
  return (
    <MuiCard className={[classes.card, className].filter(Boolean).join(" ")}>
      <MuiCardContent className={classes.content}>
        {(title || icon || action) && (
            <Stack direction="row" className={description || children ? `${classes.header} ${classes.spacedBelow}` : classes.header}>
                <Stack direction="row" spacing={2} className={classes.heading}>
                    {icon}
                    {title && (
                        typeof title === 'string' ? 
                        <Typography variant="h6">{title}</Typography> : 
                        title
                    )}
                </Stack>
                {action && <Box>{action}</Box>}
            </Stack>
        )}

        {description && (
            <Box className={children ? classes.spacedBelow : undefined}>
                {typeof description === 'string' ? (
                    <Typography variant="body2" color="text.secondary">
                        {description}
                    </Typography>
                ) : description}
            </Box>
        )}

        {children}
      </MuiCardContent>
    </MuiCard>
  );
}
