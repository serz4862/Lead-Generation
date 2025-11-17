# LeadForge Setup Guide

This guide will help you get LeadForge up and running locally or in production.

## Prerequisites

- Node.js 18+ and npm
- PostgreSQL 13+
- Redis 6+
- Docker and Docker Compose (optional for containerized setup)

## Quick Start with Docker Compose

1. **Clone and Setup Environment**
   ```bash
   cd "Lead generation AI assistance"
   
   # Create environment files from templates
   cp backend/environment.template backend/.env
   cp frontend/environment.template frontend/.env
   ```

2. **Edit Environment Files**
   
   Update `backend/.env` with your actual values:
   ```env
   # Required: Update these with secure values
   JWT_SECRET=your-256-bit-secret-key-here
   ENCRYPTION_KEY=your-32-character-encryption-key!
   
   # Database (using Docker defaults)
   DATABASE_URL=postgresql://leadforge:password@postgres:5432/leadforge
   
   # Redis (using Docker defaults) 
   REDIS_URL=redis://redis:6379
   
   # Optional: Add your API keys
   CLEARBIT_API_KEY=your-clearbit-key
   HUNTER_API_KEY=your-hunter-key
   SENDGRID_API_KEY=your-sendgrid-key
   STRIPE_SECRET_KEY=your-stripe-key
   ```

   Update `frontend/.env`:
   ```env
   VITE_API_BASE_URL=http://localhost:3000/api/v1
   VITE_STRIPE_PUBLISHABLE_KEY=pk_test_your_stripe_key
   ```

3. **Start All Services**
   ```bash
   docker-compose up -d
   ```

4. **Initialize Database**
   ```bash
   # Run database migrations
   docker-compose exec backend npm run db:migrate
   ```

5. **Access the Application**
   - Frontend: http://localhost:5173
   - Backend API: http://localhost:3000
   - API Documentation: http://localhost:3000/api-docs

## Manual Setup (Without Docker)

### 1. Database Setup

```bash
# Install and start PostgreSQL
createdb leadforge
psql leadforge < database/schema.sql
```

### 2. Redis Setup

```bash
# Install and start Redis
redis-server
```

### 3. Backend Setup

```bash
cd backend

# Install dependencies
npm install

# Setup environment
cp environment.template .env
# Edit .env with your values

# Start the server
npm run dev
```

### 4. Frontend Setup

```bash
cd frontend

# Install dependencies  
npm install

# Setup environment
cp environment.template .env
# Edit .env with your values

# Start the development server
npm run dev
```

## Environment Variables Reference

### Backend (.env)

| Variable | Description | Required | Default |
|----------|-------------|----------|---------|
| `NODE_ENV` | Environment mode | No | development |
| `PORT` | Server port | No | 3000 |
| `DATABASE_URL` | PostgreSQL connection string | Yes | - |
| `REDIS_URL` | Redis connection string | Yes | - |
| `JWT_SECRET` | JWT signing secret (256+ bits) | Yes | - |
| `ENCRYPTION_KEY` | Data encryption key (32 chars) | Yes | - |
| `CLEARBIT_API_KEY` | Clearbit API key | No | - |
| `HUNTER_API_KEY` | Hunter.io API key | No | - |
| `SENDGRID_API_KEY` | SendGrid API key | No | - |
| `STRIPE_SECRET_KEY` | Stripe secret key | No | - |
| `CORS_ORIGIN` | Frontend URL for CORS | Yes | http://localhost:5173 |

### Frontend (.env)

| Variable | Description | Required | Default |
|----------|-------------|----------|---------|
| `VITE_API_BASE_URL` | Backend API URL | Yes | http://localhost:3000/api/v1 |
| `VITE_STRIPE_PUBLISHABLE_KEY` | Stripe publishable key | No | - |
| `VITE_APP_NAME` | Application name | No | LeadForge |

## API Testing

### Authentication Endpoints

1. **Register a new user:**
   ```bash
   curl -X POST http://localhost:3000/api/v1/auth/register \
     -H "Content-Type: application/json" \
     -d '{
       "email": "test@example.com",
       "password": "securepassword123",
       "firstName": "John",
       "lastName": "Doe"
     }'
   ```

2. **Login:**
   ```bash
   curl -X POST http://localhost:3000/api/v1/auth/login \
     -H "Content-Type: application/json" \
     -d '{
       "email": "test@example.com",
       "password": "securepassword123"
     }'
   ```

3. **Access protected endpoints:**
   ```bash
   # Use the token from login response
   curl -X GET http://localhost:3000/api/v1/leads \
     -H "Authorization: Bearer YOUR_JWT_TOKEN"
   ```

### Lead Search Endpoints

1. **Start a lead search:**
   ```bash
   curl -X POST http://localhost:3000/api/v1/lead-search \
     -H "Authorization: Bearer YOUR_JWT_TOKEN" \
     -H "Content-Type: application/json" \
     -d '{
       "query": {
         "industry": "SaaS",
         "role": "CEO",
         "location": "San Francisco, CA",
         "company_size": "50-200"
       },
       "limit": 50
     }'
   ```

2. **Check search status:**
   ```bash
   curl -X GET http://localhost:3000/api/v1/lead-search/SEARCH_ID/status \
     -H "Authorization: Bearer YOUR_JWT_TOKEN"
   ```

## Deployment

### Production Environment

1. **Update environment variables** for production:
   ```env
   NODE_ENV=production
   DATABASE_URL=postgresql://user:pass@prod-db:5432/leadforge
   REDIS_URL=redis://prod-redis:6379
   CORS_ORIGIN=https://yourdomain.com
   ```

2. **Deploy with Kubernetes:**
   ```bash
   # Apply Kubernetes manifests
   kubectl apply -f k8s/production/
   ```

3. **Deploy with Docker:**
   ```bash
   # Build and push images
   docker build -t leadforge-backend ./backend
   docker build -t leadforge-frontend ./frontend
   
   # Deploy to your container platform
   ```

## Troubleshooting

### Common Issues

1. **Database Connection Error**
   - Verify PostgreSQL is running
   - Check DATABASE_URL format
   - Ensure database exists

2. **Redis Connection Error**
   - Verify Redis is running
   - Check REDIS_URL format

3. **CORS Errors**
   - Verify CORS_ORIGIN matches frontend URL
   - Check for trailing slashes

4. **API Key Errors**
   - Verify all required API keys are set
   - Check API key permissions

### Health Checks

- Backend health: `GET /health`
- Backend readiness: `GET /ready`
- Database status: Check server logs

### Logs

- Backend logs: `./backend/logs/app.log`
- Docker logs: `docker-compose logs backend`

## Next Steps

1. Configure external API integrations (Clearbit, Hunter.io, etc.)
2. Set up monitoring and alerts
3. Configure backup strategies
4. Set up SSL certificates
5. Configure domain and DNS

For more details, see the main [README.md](README.md) file.
