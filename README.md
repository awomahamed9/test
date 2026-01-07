# FARO RAG Pipeline

AWS-gebaseerde RAG (Retrieval-Augmented Generation) pipeline voor document processing.

## Architecture

```
Text → Chunking Service → S3 → Embeddings Service → Qdrant Vector DB
```

## Services

| Service | Beschrijving | Port |
|---------|--------------|------|
| `document-chunking` | Splitst tekst in chunks, slaat op in S3 | 8000 |
| `embeddings-engine` | Genereert embeddings, slaat op in Qdrant | 8001 |

## Infrastructure

- **EKS Cluster**: `faro-rag-cluster` (eu-central-1)
- **S3 Bucket**: `faro-rag-documents-eu-central-1`
- **Vector DB**: Qdrant (in-cluster)
- **Namespace**: `rag-services`

## Project Structure

```
├── ecr/
│   ├── document-chunking/    # Chunking microservice
│   └── embeddings-engine/    # Embeddings microservice
├── k8s/                      # Kubernetes manifests
├── iam/                      # IAM policies (IRSA)
├── demo/                     # Demo scripts
└── *.tf                      # Terraform infrastructure
```