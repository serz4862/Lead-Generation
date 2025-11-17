import React from 'react';
import { Box, Typography, Paper, Button } from '@mui/material';
import { Campaign as CampaignIcon } from '@mui/icons-material';

const OutreachCampaigns = () => {
  return (
    <Box>
      <Typography variant="h4" component="h1" fontWeight={600} gutterBottom>
        Outreach Campaigns
      </Typography>
      <Typography variant="body1" color="textSecondary" paragraph>
        Create and manage email outreach campaigns and sequences.
      </Typography>

      <Paper sx={{ p: 4, textAlign: 'center' }}>
        <CampaignIcon sx={{ fontSize: 64, color: 'grey.400', mb: 2 }} />
        <Typography variant="h6" gutterBottom>
          Outreach Campaigns Coming Soon
        </Typography>
        <Typography variant="body2" color="textSecondary" paragraph>
          Design automated email sequences and track campaign performance.
        </Typography>
        <Button variant="contained" disabled>
          Create Campaign
        </Button>
      </Paper>
    </Box>
  );
};

export default OutreachCampaigns;
