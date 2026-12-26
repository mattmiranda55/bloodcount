-- For a 16 GB machine with 10 cores. Restart PostgreSQL to apply.
alter system set shared_buffers = '4GB';
alter system set effective_cache_size = '12GB';
alter system set work_mem = '128MB';
alter system set maintenance_work_mem = '1GB';
alter system set max_wal_size = '8GB';
alter system set random_page_cost = 1.1;
alter system set max_parallel_workers_per_gather = 4;
alter system set max_parallel_workers = 10;
alter system set max_worker_processes = 16;
