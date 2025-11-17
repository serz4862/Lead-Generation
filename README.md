# LeadForge - AI Lead Generation Platform

> **🚀 Complete B2B/B2C Lead Generation System with AI-Powered Intelligence**

LeadForge is a comprehensive lead generation and management platform that automates lead discovery, enrichment, verification, and outreach across all service verticals. Built with enterprise-grade architecture and modern technologies.

![LeadForge Dashboard](https://via.placeholder.com/800x400/1976d2/ffffff?text=LeadForge+Dashboard)

## ✨ Key Features

### 🎯 **Lead Discovery & Generation**
- **Multi-Source Search**: Google Search API, LinkedIn Sales Navigator, company websites
- **AI-Powered Scraping**: Compliant web scraping with robots.txt respect and rate limiting
- **Smart Filtering**: Industry, geography, company size, role-based targeting
- **Batch Processing**: Async job queue system for large-scale operations

### 💎 **Lead Enrichment & Verification**
- **API Integrations**: Clearbit, Hunter.io, FullContact connectors
- **Email Verification**: 4-stage pipeline (Syntax → MX → SMTP → Scoring)
- **Company Intelligence**: Technology stack, funding data, social profiles
- **Confidence Scoring**: ML-based quality assessment (0-1 scale)

### 📧 **Outreach Automation**
- **Multi-Channel**: Email, LinkedIn, SMS, WhatsApp sequences
- **Personalization Engine**: Dynamic token replacement with AI insights
- **Delivery Tracking**: Open rates, click tracking, reply detection
- **A/B Testing**: Template optimization and performance analytics

### 🔐 **Enterprise Security & Compliance**
- **GDPR/CCPA Compliant**: Data retention, right-to-be-forgotten, audit trails
- **API Authentication**: JWT + API Key dual authentication
- **Rate Limiting**: Subscription tier-based quotas and throttling
- **Audit Logging**: Complete activity tracking for compliance

## 🏗️ Architecture Overview

```mermaid
graph TB
    A[React Frontend] --> B[Express.js API]
    B --> C[PostgreSQL Database]
    B --> D[Redis Cache/Queue]
    B --> E[External APIs]
    
    E --> F[Clearbit]
    E --> G[Hunter.io]
    E --> H[SendGrid]
    E --> I[Twilio]
    
    B --> J[Background Jobs]
    J --> K[Lead Enrichment]
    J --> L[Email Verification]
    J --> M[Web Scraping]
    J --> N[Outreach Automation]
```

## 🛠️ Technology Stack

### **Backend**
- **Runtime**: Node.js 18+ with Express.js
- **Database**: PostgreSQL 14+ with connection pooling
- **Cache/Queue**: Redis with Bull job processing
- **Authentication**: JWT + API Key dual auth
- **Monitoring**: Prometheus metrics + Winston logging

### **Frontend**
- **Framework**: React 18 with Vite build system
- **UI Library**: Material-UI (MUI) v5 with custom theme
- **State Management**: React Query for server state
- **Form Handling**: React Hook Form with Yup validation
- **Charts**: Recharts for analytics visualization

### **Infrastructure**
- **Web Scraping**: Puppeteer + Cheerio with compliance checking
- **Email Delivery**: SendGrid/SMTP with delivery tracking
- **File Storage**: AWS S3 for exports and assets
- **Monitoring**: Prometheus + Grafana + Loki stack

## 📦 Project Structure

```
leadforge/
├── backend/                 # Node.js Express API
│   ├── src/
│   │   ├── routes/         # API endpoints
│   │   ├── models/         # Database models
│   │   ├── middleware/     # Auth, validation, rate limiting
│   │   ├── connectors/     # External API integrations
│   │   ├── scrapers/       # Web scraping system
│   │   ├── verification/   # Email validation pipeline
│   │   ├── outreach/       # Email automation
│   │   ├── queue/         # Background job processing
│   │   ├── monitoring/    # Metrics and logging
│   │   └── utils/         # Helper functions
│   ├── database/          # SQL schema and migrations
│   └── package.json
│
├── frontend/               # React application
│   ├── src/
│   │   ├── components/    # Reusable UI components
│   │   ├── pages/         # Route-based page components
│   │   ├── contexts/      # React contexts (auth, etc.)
│   │   ├── services/      # API client and utilities
│   │   └── theme.js       # Material-UI theme config
│   ├── public/
│   └── package.json
│
├── database/
│   └── schema.sql         # PostgreSQL database schema
│
├── leadforge-api.yaml     # OpenAPI 3.0 specification
└── README.md
```

## 🚀 Quick Start

### Prerequisites
- **Node.js** 18+ and npm
- **PostgreSQL** 14+
- **Redis** 6+
- **Git**

### 1. Clone and Setup

```bash
git clone <repository-url>
cd leadforge

# Install backend dependencies
cd backend
npm install

# Install frontend dependencies
cd ../frontend
npm install
```

### 2. Database Setup

```bash
# Create PostgreSQL database
createdb leadforge

# Run schema migration
psql leadforge < database/schema.sql
```

### 3. Environment Configuration

Create environment files from templates:

```bash
# Create backend environment file
cp backend/environment.template backend/.env

# Create frontend environment file  
cp frontend/environment.template frontend/.env
```

**Edit `backend/.env`** with your actual values:
```env
# Required: Update these with secure values
JWT_SECRET=your-256-bit-secret-key-here
ENCRYPTION_KEY=your-32-character-encryption-key!

# Database (using Docker defaults)
DATABASE_URL=postgresql://leadforge:password@localhost:5432/leadforge

# Redis (using Docker defaults) 
REDIS_URL=redis://localhost:6379

# Optional: Add your API keys for external services
CLEARBIT_API_KEY=your-clearbit-key
HUNTER_API_KEY=your-hunter-key
SENDGRID_API_KEY=your-sendgrid-key
STRIPE_SECRET_KEY=your-stripe-key
```

**Edit `frontend/.env`**:
```env
VITE_API_BASE_URL=http://localhost:3000/api/v1
VITE_STRIPE_PUBLISHABLE_KEY=pk_test_your_stripe_key
```

### 4. Start Development Servers

```bash
# Terminal 1: Start backend
cd backend
npm run dev

# Terminal 2: Start frontend
cd frontend
npm run dev

# Terminal 3: Start Redis
redis-server
```

### 5. Test the API

```bash
# Install ts-node for running TypeScript tests
npm install -g ts-node typescript

# Run comprehensive API tests
ts-node test-api.ts

# For Docker setup, test against containerized API
API_BASE_URL=http://localhost:3000/api/v1 ts-node test-api.ts
```

### 6. Access the Application

- **Frontend**: http://localhost:5173
- **Backend API**: http://localhost:3000
- **API Documentation**: http://localhost:3000/api-docs
- **Health Check**: http://localhost:3000/health

### 🐳 Docker Quick Start

For the fastest setup, use Docker Compose:

```bash
# Create environment files
cp backend/environment.template backend/.env
cp frontend/environment.template frontend/.env

# Edit .env files with your values (minimum: JWT_SECRET and ENCRYPTION_KEY)

# Start all services
docker-compose up -d

# Initialize database
docker-compose exec backend npm run db:migrate

# Test the API
npm install -g ts-node typescript
ts-node test-api.ts

# View logs
docker-compose logs -f backend
```

## 📋 API Documentation

The complete API specification is available in OpenAPI 3.0 format: `leadforge-api.yaml`

### Key Endpoints

```http
# Authentication
POST /api/v1/auth/login
POST /api/v1/auth/register
GET  /api/v1/auth/me

# Lead Search
POST /api/v1/lead-search
GET  /api/v1/lead-search/{jobId}

# Lead Management
GET  /api/v1/leads
POST /api/v1/leads/{leadId}/actions

# Outreach
GET  /api/v1/outreach/sequences
POST /api/v1/outreach/sequences

# Integrations
POST /api/v1/integrations/connect
GET  /api/v1/integrations
```

## 🔧 Configuration

### Subscription Tiers

| Feature | Free | Starter ($49) | Pro ($149) | Scale ($299) |
|---------|------|---------------|------------|--------------|
| Leads/month | 50 | 1,000 | 10,000 | 50,000+ |
| API calls/min | 10 | 100 | 500 | 1,000 |
| Enrichment | Basic | Full | Full + AI | Premium |
| Outreach | Manual | 100/day | 500/day | 2,000/day |
| Integrations | 1 | 3 | 10 | Unlimited |

### Supported Integrations

- **Enrichment**: Clearbit, Hunter.io, FullContact, Pipl
- **Search**: Google Custom Search, LinkedIn Sales Navigator
- **Outreach**: SendGrid, Postmark, Twilio (SMS/WhatsApp)
- **Calendar**: Google Calendar, Microsoft 365
- **CRM**: Webhooks, Zapier, custom integrations

## 🧪 Testing

```bash
# Backend tests
cd backend
npm test
npm run test:coverage

# Frontend tests
cd frontend
npm test

# API integration tests
npm run test:integration
```

## 📊 Monitoring & Observability

### Metrics (Prometheus)
- API request rates and latency
- Lead discovery and enrichment stats
- Email delivery and engagement rates
- System resource utilization

### Logging (Winston)
- Structured JSON logs with correlation IDs
- Audit trails for compliance
- Error tracking and alerting
- Performance monitoring

### Health Checks
```http
GET /health              # Basic health status
GET /metrics             # Prometheus metrics
GET /api/v1/auth/me     # Authentication test
```

## 🔒 Security Features

### Authentication & Authorization
- **Dual Auth**: JWT tokens + API keys
- **Rate Limiting**: Per-user, per-endpoint limits
- **Session Management**: Secure token refresh flow
- **Role-Based Access**: Admin/user permissions

### Data Protection
- **Encryption**: AES-256 for sensitive data at rest
- **HTTPS Enforcement**: TLS 1.2+ for all communication
- **Input Validation**: Comprehensive sanitization
- **SQL Injection**: Parameterized queries only

### Compliance
- **GDPR Article 17**: Right to be forgotten
- **Data Retention**: Configurable policies
- **Audit Logging**: Immutable activity records
- **Consent Management**: Opt-in/opt-out handling

## 🐳 Deployment

### Docker Deployment

```bash
# Build and run with Docker Compose
docker-compose up -d

# Scale workers
docker-compose up -d --scale worker=3
```

### Kubernetes Deployment

```bash
# Apply Kubernetes manifests
kubectl apply -f k8s/

# Scale horizontally
kubectl scale deployment leadforge-api --replicas=3
```

### Environment Variables (Production)

```env
NODE_ENV=production
DATABASE_URL=postgresql://user:pass@postgres:5432/leadforge
REDIS_URL=redis://redis:6379
JWT_SECRET=production-secret-key-256-bits
ENCRYPTION_KEY=32-character-encryption-key
```

## 🛡️ Compliance & Legal

### Data Processing
- **Lawful Basis**: Legitimate interest for B2B lead generation
- **Data Minimization**: Only collect necessary information
- **Purpose Limitation**: Use data only for specified purposes
- **Retention Limits**: Automatic data purging after 90 days

### Web Scraping Compliance
- **Robots.txt Respect**: Automatic checking and compliance
- **Rate Limiting**: Respectful request frequency (1-2 sec delays)
- **Terms of Service**: Manual review for restricted sites
- **CAPTCHA Handling**: Human escalation for protected content

## 🤝 Contributing

1. **Fork** the repository
2. **Create** a feature branch (`git checkout -b feature/amazing-feature`)
3. **Commit** changes (`git commit -m 'Add amazing feature'`)
4. **Push** to branch (`git push origin feature/amazing-feature`)
5. **Open** a Pull Request

### Development Guidelines
- Follow ESLint configuration for code style
- Write tests for new features
- Update documentation for API changes
- Ensure GDPR compliance for data handling

## 📄 License

This project is licensed under the **MIT License** - see the [LICENSE](LICENSE) file for details.

## 📞 Support

- **Documentation**: [Full API Docs](./leadforge-api.yaml)
- **Issues**: [GitHub Issues](../../issues)
- **Email**: support@leadforge.ai
- **Discord**: [LeadForge Community](https://discord.gg/leadforge)

---

**Built with ❤️ by the LeadForge Team**

*LeadForge - Transforming the way businesses discover and connect with their ideal customers.*
