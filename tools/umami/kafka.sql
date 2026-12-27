-- Lets Umami send events through Kafka to ClickHouse. Umami still supports this when KAFKA_URL and KAFKA_BROKER are set, but
-- took these tables out of its schema in December 2023. They follow the ones it had, with today's columns. See README.md.
create table website_event_queue as website_event engine = Kafka
settings kafka_broker_list = '127.0.0.1:9092', kafka_topic_list = 'event', kafka_group_name = 'event_consumer_group',
 kafka_format = 'JSONEachRow', kafka_max_block_size = 1048576, kafka_handle_error_mode = 'stream';
create materialized view website_event_queue_mv to website_event as select * from website_event_queue;
