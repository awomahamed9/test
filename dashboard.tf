resource "kubernetes_config_map" "rag_dashboard" {
  metadata {
    name      = "rag-performance-dashboard"
    namespace = "monitoring"
    labels = {
      grafana_dashboard = "1" # This label tells Grafana "Import me!"
    }
  }

  depends_on = [helm_release.kube_prometheus_stack]

  data = {
    "rag-dashboard.json" = <<EOF
{
  "title": "FARO RAG Pipeline Performance",
  "panels": [
    {
      "title": "Total Vectors in Postgres",
      "type": "stat",
      "targets": [
        { "expr": "pg_stat_user_tables_n_live_tup{relname='embeddings'}" }
      ],
      "gridPos": { "h": 4, "w": 6, "x": 0, "y": 0 }
    },
    {
      "title": "Embedding Service CPU Usage",
      "type": "timeseries",
      "targets": [
        { "expr": "rate(container_cpu_usage_seconds_total{pod=~'embeddings-engine.*'}[5m])" }
      ],
      "gridPos": { "h": 8, "w": 12, "x": 0, "y": 4 }
    }
  ]
}
EOF
  }
}