#!/usr/bin/env node

/**
 * LeadForge API Test Script
 * This script tests the core API endpoints to ensure they work correctly
 */

import axios, { AxiosResponse, AxiosError } from 'axios';

const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:3000/api/v1';

// Test configuration
interface TestUser {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  company: string;
}

const testUser: TestUser = {
  email: 'test@example.com',
  password: 'TestPassword123!',
  firstName: 'John',
  lastName: 'Doe',
  company: 'Test Company'
};

let authToken = '';
let apiKey = '';

interface ApiRequestResult {
  success: boolean;
  data?: any;
  error?: any;
  status: number;
}

// Helper function for making API requests
async function apiRequest(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  endpoint: string,
  data: any = null,
  headers: Record<string, string> = {}
): Promise<ApiRequestResult> {
  try {
    const config = {
      method,
      url: `${API_BASE_URL}${endpoint}`,
      headers: {
        'Content-Type': 'application/json',
        ...headers
      },
      data
    };
    
    const response: AxiosResponse = await axios(config);
    return { success: true, data: response.data, status: response.status };
  } catch (error: any) {
    const axiosError = error as AxiosError;
    return {
      success: false,
      error: axiosError.response?.data || axiosError.message,
      status: axiosError.response?.status || 500
    };
  }
}

// Test functions
async function testHealthCheck(): Promise<boolean> {
  console.log('\n🔍 Testing health check...');
  const result = await apiRequest('GET', '/health');
  
  if (result.success) {
    console.log('✅ Health check passed');
    return true;
  } else {
    console.log('❌ Health check failed:', result.error);
    return false;
  }
}

async function testUserRegistration(): Promise<boolean> {
  console.log('\n📝 Testing user registration...');
  
  const result = await apiRequest('POST', '/auth/register', {
    email: testUser.email,
    password: testUser.password,
    first_name: testUser.firstName,
    last_name: testUser.lastName,
    company: testUser.company
  });
  
  if (result.success) {
    console.log('✅ User registration successful');
    authToken = result.data.data.token;
    apiKey = result.data.data.api_key;
    console.log(`📋 Token: ${authToken.substring(0, 20)}...`);
    console.log(`🔑 API Key: ${apiKey}`);
    return true;
  } else {
    console.log('❌ User registration failed:', result.error);
    if (result.status === 409) {
      console.log('ℹ️  User already exists, trying login...');
      return await testUserLogin();
    }
    return false;
  }
}

async function testUserLogin(): Promise<boolean> {
  console.log('\n🔐 Testing user login...');
  
  const result = await apiRequest('POST', '/auth/login', {
    email: testUser.email,
    password: testUser.password
  });
  
  if (result.success) {
    console.log('✅ User login successful');
    authToken = result.data.data.token;
    console.log(`📋 Token: ${authToken.substring(0, 20)}...`);
    return true;
  } else {
    console.log('❌ User login failed:', result.error);
    return false;
  }
}

async function testAuthenticatedEndpoint(): Promise<boolean> {
  console.log('\n👤 Testing authenticated endpoint...');
  
  const result = await apiRequest('GET', '/auth/me', null, {
    'Authorization': `Bearer ${authToken}`
  });
  
  if (result.success) {
    console.log('✅ Authenticated request successful');
    console.log(`📊 User: ${result.data.data.user.email} (${result.data.data.user.subscription_tier})`);
    return true;
  } else {
    console.log('❌ Authenticated request failed:', result.error);
    return false;
  }
}

async function testApiKeyAuth(): Promise<boolean> {
  console.log('\n🔑 Testing API key authentication...');
  
  if (!apiKey) {
    console.log('⚠️  No API key available, skipping test');
    return true;
  }
  
  const result = await apiRequest('GET', '/auth/me', null, {
    'X-API-Key': apiKey
  });
  
  if (result.success) {
    console.log('✅ API key authentication successful');
    return true;
  } else {
    console.log('❌ API key authentication failed:', result.error);
    return false;
  }
}

async function testLeadSearch(): Promise<string | false> {
  console.log('\n🔍 Testing lead search...');
  
  const searchQuery = {
    query: {
      industry: 'Technology',
      role: 'CEO',
      location: 'San Francisco',
      company_size: '50-200'
    },
    limit: 10
  };
  
  const result = await apiRequest('POST', '/lead-search', searchQuery, {
    'Authorization': `Bearer ${authToken}`
  });
  
  if (result.success) {
    console.log('✅ Lead search initiated successfully');
    console.log(`📊 Search ID: ${result.data.data.search_id}`);
    return result.data.data.search_id;
  } else {
    console.log('❌ Lead search failed:', result.error);
    return false;
  }
}

async function testSearchStatus(searchId: string): Promise<boolean> {
  console.log('\n📊 Testing search status...');
  
  if (!searchId) {
    console.log('⚠️  No search ID available, skipping test');
    return true;
  }
  
  const result = await apiRequest('GET', `/lead-search/${searchId}/status`, null, {
    'Authorization': `Bearer ${authToken}`
  });
  
  if (result.success) {
    console.log('✅ Search status retrieved successfully');
    console.log(`📊 Status: ${result.data.data.status}`);
    return true;
  } else {
    console.log('❌ Search status failed:', result.error);
    return false;
  }
}

async function testLeadsList(): Promise<boolean> {
  console.log('\n📋 Testing leads list...');
  
  const result = await apiRequest('GET', '/leads?limit=10', null, {
    'Authorization': `Bearer ${authToken}`
  });
  
  if (result.success) {
    console.log('✅ Leads list retrieved successfully');
    console.log(`📊 Found ${result.data.data?.length || 0} leads`);
    return true;
  } else {
    console.log('❌ Leads list failed:', result.error);
    return false;
  }
}

async function testInvalidAuth(): Promise<boolean> {
  console.log('\n🚫 Testing invalid authentication...');
  
  const result = await apiRequest('GET', '/auth/me', null, {
    'Authorization': 'Bearer invalid-token'
  });
  
  if (!result.success && result.status === 401) {
    console.log('✅ Invalid auth correctly rejected');
    return true;
  } else {
    console.log('❌ Invalid auth test failed - should have been rejected');
    return false;
  }
}

// Main test runner
async function runTests(): Promise<void> {
  console.log('🚀 Starting LeadForge API Tests');
  console.log(`🎯 API Base URL: ${API_BASE_URL}`);
  
  const tests = [
    { name: 'Health Check', fn: testHealthCheck },
    { name: 'User Registration', fn: testUserRegistration },
    { name: 'Authenticated Endpoint', fn: testAuthenticatedEndpoint },
    { name: 'API Key Authentication', fn: testApiKeyAuth },
    { name: 'Lead Search', fn: testLeadSearch },
    { name: 'Leads List', fn: testLeadsList },
    { name: 'Invalid Authentication', fn: testInvalidAuth }
  ];
  
  let passed = 0;
  let failed = 0;
  let searchId: string | null = null;
  
  for (const test of tests) {
    try {
      const result = await test.fn();
      if (test.name === 'Lead Search' && result) {
        searchId = result as string;
      }
      
      if (result) {
        passed++;
      } else {
        failed++;
      }
    } catch (error: any) {
      console.log(`❌ ${test.name} threw an error:`, error.message);
      failed++;
    }
    
    // Small delay between tests
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  
  // Test search status after a delay if we have a search ID
  if (searchId) {
    await new Promise(resolve => setTimeout(resolve, 1000));
    try {
      const result = await testSearchStatus(searchId);
      if (result) passed++;
      else failed++;
    } catch (error: any) {
      console.log('❌ Search Status threw an error:', error.message);
      failed++;
    }
  }
  
  console.log('\n📊 Test Results:');
  console.log(`✅ Passed: ${passed}`);
  console.log(`❌ Failed: ${failed}`);
  console.log(`📈 Success Rate: ${Math.round((passed / (passed + failed)) * 100)}%`);
  
  if (failed === 0) {
    console.log('\n🎉 All tests passed! LeadForge API is working correctly.');
    process.exit(0);
  } else {
    console.log('\n⚠️  Some tests failed. Please check the API setup and try again.');
    process.exit(1);
  }
}

// Handle command line arguments
if (process.argv.includes('--help')) {
  console.log(`
LeadForge API Test Script

Usage: ts-node test-api.ts [options]

Options:
  --help          Show this help message
  
Environment Variables:
  API_BASE_URL    Base URL for the API (default: http://localhost:3000/api/v1)

Examples:
  ts-node test-api.ts
  API_BASE_URL=https://api.leadforge.ai/v1 ts-node test-api.ts
  `);
  process.exit(0);
}

// Run tests
runTests().catch(error => {
  console.error('💥 Test runner crashed:', error);
  process.exit(1);
});
