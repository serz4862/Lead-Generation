import React from 'react';
import { Box, Typography, Paper, Button } from '@mui/material';
import { People as PeopleIcon } from '@mui/icons-material';

const LeadManagement = () => {
  return (
    <Box>
      <Typography variant="h4" component="h1" fontWeight={600} gutterBottom>
        Lead Management
      </Typography>
      <Typography variant="body1" color="textSecondary" paragraph>
        Manage and organize your lead database.
      </Typography>

      <Paper sx={{ p: 4, textAlign: 'center' }}>
        <PeopleIcon sx={{ fontSize: 64, color: 'grey.400', mb: 2 }} />
        <Typography variant="h6" gutterBottom>
          Lead Management Coming Soon
        </Typography>
        <Typography variant="body2" color="textSecondary" paragraph>
          View, edit, and organize your leads with advanced filtering and bulk actions.
        </Typography>
        <Button variant="contained" disabled>
          View All Leads
        </Button>
      </Paper>
    </Box>
  );
};

export default LeadManagement;
