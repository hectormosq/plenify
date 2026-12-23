"use client";

import CategoryTag from "@/app/components/categories/CategoryTag";
import { usePlenifyState } from "@/app/hooks/usePlenifyState";
import { Box, Button, Card, CardContent, Typography } from "@mui/material";
import React from "react";

const CategoriesPage = () => {
  const { loading, categories, resetCategories } = usePlenifyState();
  return (
    <>
      {loading ? (
        <div>Loading...</div>
      ) : (
        <Box p={3}>
          <Box display="flex" justifyContent="space-between" alignItems="center" mb={2}>
            <Typography variant="h5">
              All Categories
            </Typography>
            <Button variant="outlined" color="secondary" onClick={resetCategories}>
              Reset Categories
            </Button>
          </Box>
          <Card>
            <CardContent>
              <Box display="flex" flexWrap="wrap" gap={1}>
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
