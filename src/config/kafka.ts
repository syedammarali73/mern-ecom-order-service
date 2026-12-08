import { Kafka, type Consumer, type EachMessagePayload } from "kafkajs";
import type { MessageBroker } from "../types/broker.js";

export class KafkaBroker implements MessageBroker {
    private consumer: Consumer;
    constructor(clientId: string, brokers: string[]) {
        const kafka = new Kafka({ clientId, brokers });
        this.consumer = kafka.consumer({ groupId: clientId });
    }

    /**
     * Connect the consumer
     */
    async connectConsumer() {
        await this.consumer.connect();
    };

    /**
     * Disconnect the consumer
    */
    async disconnectConsumer() {
        await this.consumer.disconnect();
    };

    async consumeMessage(topics: string[], fromBeginning: boolean = false) {

        await this.consumer.subscribe({ topics, fromBeginning })

        await this.consumer.run({
            eachMessage: async ({ topic, partition, message }: EachMessagePayload) => {
                // logic to handle incoming message
                console.log({
                    value: message.value?.toString(),
                    topic,
                    partition
                });

            }
        })
    };
}