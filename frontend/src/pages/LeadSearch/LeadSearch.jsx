import React from 'react';
import { Box, Typography, Paper, Button } from '@mui/material';
import { Search as SearchIcon } from '@mui/icons-material';

const LeadSearch = () => {
  return (
    <Box>
      <Typography variant="h4" component="h1" fontWeight={600} gutterBottom>
        Lead Search
      </Typography>
      <Typography variant="body1" color="textSecondary" paragraph>
        Search and discover new leads based on your criteria.
      </Typography>

      <Paper sx={{ p: 4, textAlign: 'center' }}>
        <SearchIcon sx={{ fontSize: 64, color: 'grey.400', mb: 2 }} />
        <Typography variant="h6" gutterBottom>
          Lead Search Coming Soon
        </Typography>
        <Typography variant="body2" color="textSecondary" paragraph>
          Advanced lead search functionality with filters for industry, company size, location, and more.
        </Typography>
        <Button variant="contained" disabled>
          Start New Search
        </Button>
      </Paper>
    </Box>
  );
};

export default LeadSearch;
