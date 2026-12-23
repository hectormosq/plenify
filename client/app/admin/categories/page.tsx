"use client";

import CategoryTag from "@/app/components/categories/CategoryTag";
import { usePlenifyState } from "@/app/hooks/usePlenifyState";
import { Box, Button, Card, CardContent, Typography } from "@mui/material";
import React from "react";
import classes from "./categories.module.scss";

const CategoriesPage = () => {
  const { loading, categories, resetCategories } = usePlenifyState();
  return (
    <>
      {loading ? (
        <div>Loading...</div>
      ) : (
        <Box className={classes.page}>
          <Box className={classes.header}>
            <Typography variant="h5">
              All Categories
            </Typography>
            <Button variant="outlined" color="secondary" onClick={resetCategories}>
              Reset Categories
            </Button>
          </Box>
          <Card>
            <CardContent>
              <Box className={classes.tags}>
                {Object.keys(categories).map((id) => (
                  <CategoryTag key={id} id={id} />
                ))}
              </Box>
            </CardContent>
          </Card>
        </Box>
      )}
    </>
  );
};

export default CategoriesPage;
