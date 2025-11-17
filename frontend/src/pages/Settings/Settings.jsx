import React from 'react';
import { Box, Typography, Paper, Button } from '@mui/material';
import { Settings as SettingsIcon } from '@mui/icons-material';

const Settings = () => {
  return (
    <Box>
      <Typography variant="h4" component="h1" fontWeight={600} gutterBottom>
        Settings
      </Typography>
      <Typography variant="body1" color="textSecondary" paragraph>
        Manage your account settings and integrations.
      </Typography>

      <Paper sx={{ p: 4, textAlign: 'center' }}>
        <SettingsIcon sx={{ fontSize: 64, color: 'grey.400', mb: 2 }} />
        <Typography variant="h6" gutterBottom>
          Settings Coming Soon
        </Typography>
        <Typography variant="body2" color="textSecondary" paragraph>
          Configure your profile, API integrations, and notification preferences.
        </Typography>
        <Button variant="contained" disabled>
          Edit Settings
        </Button>
      </Paper>
    </Box>
  );
};

export default Settings;
